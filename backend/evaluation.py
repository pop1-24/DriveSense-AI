"""Bounded offline replay with per-job models and no webcam or SQLite ownership."""
import logging
import math
import os
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from backend.evaluation_metrics import LABELS, Annotation, evaluate_predictions, parse_annotations
from backend.vision.constants import DEFAULT_CONFIG
from backend.vision.detector import PhoneDetector
from backend.vision.face_mesh import FaceMeshDetector
from backend.vision.state_machine import DriverStateMachine

router = APIRouter(prefix="/api/evaluation", tags=["evaluation"])
logger = logging.getLogger(__name__)
MAX_BYTES = max(1, min(500, int(os.getenv("DRIVESENSE_EVALUATION_MB", "50")))) * 1024 * 1024
MAX_FRAMES = max(1, min(12000, int(os.getenv("DRIVESENSE_EVALUATION_FRAMES", "3600"))))
MAX_SECONDS = 120
EXTENSIONS = {".mp4", ".mov", ".avi", ".webm", ".mkv"}
ACTIVE = {"awaiting_upload", "uploading", "processing", "cancelling"}
lock = threading.Lock()
jobs = {}


class CreateEvaluation(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    size: int = Field(gt=0)
    annotations: str = Field(default="", max_length=220000)
    condition: str = Field(default="", max_length=160)


@dataclass
class Job:
    id: str
    extension: str
    size: int
    labels: list[Annotation]
    condition: str
    config: dict
    state: str = "awaiting_upload"
    frames: int = 0
    expected_frames: int | None = None
    uploaded_bytes: int = 0
    error: str | None = None
    report: dict | None = None
    thread: threading.Thread | None = field(default=None, repr=False)
    created: float = field(default_factory=time.monotonic)
    cancel: threading.Event = field(default_factory=threading.Event)


def snapshot(job: Job):
    return {"id": job.id, "state": job.state, "frames": job.frames,
            "expected_frames": job.expected_frames, "uploaded_bytes": job.uploaded_bytes,
            "size": job.size, "error": job.error, "report": job.report, "condition": job.condition}


def find_job(identifier: str):
    job = jobs.get(identifier)
    if not job:
        raise HTTPException(404, "Evaluation job is unavailable.")
    return job


@router.get("/limits")
def get_limits():
    return {"max_bytes": MAX_BYTES, "max_frames": MAX_FRAMES, "max_seconds": MAX_SECONDS,
            "extensions": sorted(EXTENSIONS), "labels": LABELS}


@router.post("/jobs", status_code=201)
def create_job(body: CreateEvaluation, request: Request):
    extension = Path(body.filename).suffix.lower()
    if extension not in EXTENSIONS:
        raise HTTPException(422, "Unsupported video file extension.")
    if body.size > MAX_BYTES:
        raise HTTPException(413, "Video exceeds the configured upload size.")
    try:
        labels = parse_annotations(body.annotations)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    if any(label.end > MAX_SECONDS for label in labels):
        raise HTTPException(422, "Annotations exceed the maximum evaluation duration.")
    config = {**DEFAULT_CONFIG, "phone_detect_interval": 4}
    worker = getattr(request.app.state, "dashboard_worker", None)
    if worker:
        with worker.lock:
            config.update(worker.state_machine.config)
    with lock:
        for existing in jobs.values():
            if existing.state == "awaiting_upload" and time.monotonic() - existing.created > 300:
                existing.state = "cancelled"
        if any(job.state in ACTIVE for job in jobs.values()):
            raise HTTPException(409, "Another evaluation job is active. Finish or cancel it first.")
        while len(jobs) >= 8:
            jobs.pop(next(iter(jobs)))
        job = Job(uuid.uuid4().hex, extension, body.size, labels, body.condition.strip(), config)
        jobs[job.id] = job
        return snapshot(job)


@router.put("/jobs/{identifier}/video", status_code=202)
async def upload_video(identifier: str, request: Request):
    with lock:
        job = find_job(identifier)
        if job.state != "awaiting_upload":
            raise HTTPException(409, "This job is not waiting for video.")
        job.state = "uploading"
    directory = None
    try:
        directory = TemporaryDirectory(prefix="drivesense-evaluation-")
        path = Path(directory.name) / ("input" + job.extension)
        with path.open("wb") as output:
            received = 0
            async for chunk in request.stream():
                if job.cancel.is_set():
                    raise HTTPException(409, "Upload cancelled.")
                received += len(chunk)
                if received > job.size or received > MAX_BYTES:
                    raise HTTPException(413, "Video size exceeds the declared upload length.")
                await run_in_threadpool(output.write, chunk)
                with lock:
                    job.uploaded_bytes = received
        if received != job.size:
            raise HTTPException(422, "Video upload is incomplete.")
        with lock:
            if job.cancel.is_set():
                raise HTTPException(409, "Upload cancelled.")
            job.state = "processing"
            thread = threading.Thread(target=process_job, args=(job, path, directory), daemon=True)
            job.thread = thread
            thread.start()
            result = snapshot(job)
            directory = None
            return result
    except HTTPException as error:
        with lock:
            job.state = "cancelled" if job.cancel.is_set() else "failed"
            job.error = None if job.cancel.is_set() else str(error.detail)
        raise
    except Exception as error:
        with lock:
            job.state = "cancelled" if job.cancel.is_set() else "failed"
            job.error = None if job.cancel.is_set() else "Video upload interrupted."
        raise HTTPException(422, "Video upload interrupted.") from error
    finally:
        if directory is not None:
            directory.cleanup()
            with lock:
                if job.state in {"uploading", "cancelling"}:
                    job.state = "cancelled" if job.cancel.is_set() else "failed"
                    if job.state == "failed":
                        job.error = "Video upload interrupted."


@router.get("/jobs/{identifier}")
def get_job(identifier: str):
    with lock:
        return snapshot(find_job(identifier))


@router.delete("/jobs/{identifier}")
def cancel_job(identifier: str):
    with lock:
        job = find_job(identifier)
        if job.state in ACTIVE:
            job.cancel.set()
            job.state = "cancelled" if job.state == "awaiting_upload" else "cancelling"
        return snapshot(job)


def process_job(job: Job, path: Path, directory: TemporaryDirectory):
    try:
        result = replay(job, path)
        with lock:
            job.report = None if job.cancel.is_set() else result
            job.state = "cancelled" if job.cancel.is_set() else "completed"
    except Exception as error:
        logger.exception("Offline evaluation failed")
        with lock:
            job.state = "cancelled" if job.cancel.is_set() else "failed"
            job.error = None if job.cancel.is_set() else (
                str(error) if isinstance(error, ValueError) else "Could not process this video."
            )
    finally:
        directory.cleanup()


def stop_evaluations():
    """Cancel replay work and allow its owner to close the decoder and temporary file."""
    with lock:
        threads = [job.thread for job in jobs.values() if job.thread and job.thread.is_alive()]
        for job in jobs.values():
            if job.state in ACTIVE:
                job.cancel.set()
                if job.state == "awaiting_upload":
                    job.state = "cancelled"
    for thread in threads:
        thread.join(timeout=5)
        if thread.is_alive():
            logger.warning("Replay decoder did not exit within the shutdown timeout")


def replay(job: Job, path: Path):
    capture = cv2.VideoCapture(str(path))
    face = None
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        raw_frame_count = capture.get(cv2.CAP_PROP_FRAME_COUNT)
        frame_count = int(raw_frame_count) if math.isfinite(raw_frame_count) and raw_frame_count > 0 else 0
        if not capture.isOpened() or not math.isfinite(fps) or fps <= 0:
            raise ValueError("Video cannot be decoded or has no usable frame rate.")
        if frame_count and (frame_count > MAX_FRAMES or frame_count / fps > MAX_SECONDS):
            raise ValueError("Video exceeds the evaluation duration or frame limit.")
        with lock:
            job.expected_frames = frame_count or None
        if job.cancel.is_set():
            return None
        face = FaceMeshDetector()
        phone = PhoneDetector(conf_threshold=job.config["phone_conf_threshold"],
                              detect_interval=job.config.get("phone_detect_interval", 4))
        machine = DriverStateMachine(job.config)
        samples, events = [], []
        next_sample = 0.0
        face_time = phone_time = latency = 0.0
        face_calls = phone_calls = frames = 0
        started = time.perf_counter()
        while not job.cancel.is_set():
            ok, frame = capture.read()
            if not ok:
                break
            stamp = frames / fps
            if frames >= MAX_FRAMES or stamp >= MAX_SECONDS:
                raise ValueError("Decoded video exceeds the evaluation duration or frame limit.")
            frame_started = time.perf_counter()
            height, width = frame.shape[:2]
            scale = min(1, 640 / width, 480 / height)
            if scale < 1:
                frame = cv2.resize(frame, (max(1, int(width * scale)), max(1, int(height * scale))))
            infer = time.perf_counter()
            mesh = face.process(frame, stamp)
            face_time += time.perf_counter() - infer
            face_calls += 1
            count = phone.inference_count
            infer = time.perf_counter()
            boxes = []
            pose_valid = mesh.face_detected and mesh.rvec is not None and mesh.tvec is not None
            if pose_valid:
                boxes = phone.detect(frame, stamp)
            else:
                phone.reset()
            if phone.inference_count != count:
                phone_time += time.perf_counter() - infer
                phone_calls += 1
            result = machine.process(mesh.ear, mesh.mar,
                                     mesh.pitch if pose_valid else None, mesh.yaw if pose_valid else None,
                                     mesh.roll if pose_valid else None,
                                     bool(boxes) if phone.last_inference_ok else None, now=stamp)

            events.extend(asdict(event) for event in machine.pop_completed_events())
            if stamp + 1e-9 >= next_sample:
                cues = set(result["risk_cues"])
                validity = result["signal_validity"]
                predicted = {label: (label in cues if validity.get(label) else None)
                             for label in LABELS if label != "normal"}
                predicted["normal"] = not cues if all(validity.values()) else None
                samples.append({"time_sec": round(stamp, 6), "state": result["state"], "predictions": predicted,
                                **{key: result[key] for key in ("ear", "mar", "yaw", "pitch", "roll")}})
                next_sample = (int(stamp * 5 + 1e-8) + 1) / 5

            latency += time.perf_counter() - frame_started
            frames += 1
            if frames % 5 == 0:
                with lock:
                    job.frames = frames

        if job.cancel.is_set():
            return None
        if not frames:
            raise ValueError("Video contained no decodable frames.")
        duration = frames / fps
        if any(label.end > duration + 1 / fps for label in job.labels):
            raise ValueError("An annotation ends beyond the decoded video.")
        machine.interrupt(duration)
        events.extend(asdict(event) for event in machine.pop_completed_events())
        with lock:
            job.frames = frames
        return {
            "condition": job.condition, "frames": frames, "video_fps": fps, "duration_sec": duration,
            "sample_target_hz": 5, "configuration": job.config, "annotations": [asdict(item) for item in job.labels],
            "processing_fps": round(frames / max(time.perf_counter() - started, .000001), 2),
            "average_processing_ms": round(latency * 1000 / frames, 2),
            "average_face_ms": round(face_time * 1000 / face_calls, 2),
            "average_phone_ms": round(phone_time * 1000 / phone_calls, 2) if phone_calls else None,
            "face_calls": face_calls, "phone_calls": phone_calls,
            "samples": samples, "events": events, "metrics": evaluate_predictions(samples, job.labels),
        }
    finally:
        capture.release()
        if face is not None:
            face.close()
