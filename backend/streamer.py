from collections import deque
import logging
import sqlite3
import os
import threading
import time
import uuid
from typing import Any, Optional

import cv2
import psutil

from backend.db.database import create_session, end_session, log_events
from backend.telemetry.ev_sim import EVTelemetrySimulator
from backend.test_vision import generate_synthetic_frame
from backend.vision.detector import PhoneDetector
from backend.vision.face_mesh import FaceMeshDetector, FaceMeshResult
from backend.vision.state_machine import DriverStateMachine

logger = logging.getLogger(__name__)

MONITORING_MESSAGES = {
    "starting": "Waiting for monitoring data",
    "synthetic": "Synthetic preview Â· live detection unavailable",
    "camera_unavailable": "Webcam unavailable Â· showing synthetic preview",
    "face_missing": "No driver face detected",
    "pose_unavailable": "Facial measurements or head pose unavailable",
    "detection_failed": "Face detection unavailable",
    "phone_unavailable": "Phone detection unavailable",
    "stale": "Monitoring data is stale",
    "face_ambiguous": "More than one face detected Â· driver selection unavailable",
    "lighting_degraded": "Lighting too dark or bright for reliable facial tracking",
    "landmarks_unreliable": "Some facial landmarks are unreliable",
    "invalid_frame": "Invalid camera frame",
}


class VisionStreamer:
    def __init__(self, camera_index: int = 0):
        self.camera_index = camera_index
        self.running = False
        self.closed = False
        self.thread: Optional[threading.Thread] = None
        self.camera_thread: Optional[threading.Thread] = None
        self.frame_ready = threading.Condition()
        self.phone_ready = threading.Condition()
        self.phone_thread: threading.Thread | None = None
        self.phone_request = None
        self.phone_result = None
        self.phone_key = None
        self.phone_generation = 0
        self.phone_busy = False
        self.phone_frames = 0
        self.phone_calls = deque(maxlen=600)
        self.latest_input = None
        self.capture_sequence = 0
        self.capture_samples = deque(maxlen=600)
        self.dropped_frames = 0
        self.last_jpeg_at = 0.0
        self.process = psutil.Process()
        self.resource_sample_at = 0.0
        self.resources = {}
        self.stream_lock = threading.Lock()
        self.stream_clients = 0
        self.stream_deliveries = deque(maxlen=1200)
        self.last_db_failure = 0.0

        self.show_mesh = True
        self.show_pose_axes = True
        self.show_yolo = True
        self.force_synthetic = os.environ.get("DRIVESENSE_SYNTHETIC") == "1"

        try:
            self.face_detector = FaceMeshDetector()
        except Exception:
            logger.exception("Face model could not initialize")
            self.face_detector = None
        self.phone_detector = PhoneDetector()
        self.state_machine = DriverStateMachine()
        self.ev_sim = EVTelemetrySimulator()
        self.ev_status = self.ev_sim.update("NORMAL", delta_sec=0)

        self.lock = threading.Lock()
        self.current_session_id = self._new_session_id()
        self.session_started_at = create_session(self.current_session_id)["start_time"]
        self.session_active = True
        self.latest_jpeg: Optional[bytes] = None
        self.latest_telemetry: dict[str, Any] = {}
        self.latest_frame_time = 0.0
        self.frame_sequence = 0
        self.performance_source = None
        self.samples = {key: deque(maxlen=600) for key in ("capture", "jpeg", "face", "phone", "processing", "read")}
        self.fps = 0.0
        self.clock_offset = time.time() - time.monotonic()

    @staticmethod
    def _new_session_id():
        return f"session_{uuid.uuid4().hex}"

    def start(self):
        """Start the background vision and capture thread."""
        if not self.running:
            self.running = True
            self.phone_thread = threading.Thread(target=self._phone_loop, name="drivesense-phone", daemon=True)
            self.phone_thread.start()
            self.thread = threading.Thread(target=self._capture_loop, daemon=True)
            self.thread.start()

    def stop(self):
        """Wait for the worker to release the camera, then finalize its session."""
        if self.closed:
            return
        with self.frame_ready:
            self.running = False
            self.frame_ready.notify_all()
        with self.phone_ready:
            self.phone_ready.notify_all()
        if self.thread is not None:
            self.thread.join()
        if self.phone_thread is not None:
            self.phone_thread.join(timeout=7)
            if self.phone_thread.is_alive():
                logger.warning("Phone inference did not return before shutdown")
        try:
            self.end_current_session()
        finally:
            self.closed = True
            if self.face_detector is not None:
                self.face_detector.close()

    def start_new_session(self, resume_only: bool = False) -> dict[str, Any]:
        with self.lock:
            if resume_only and self.session_active:
                return {"id": self.current_session_id, "start_time": self.session_started_at, "status": "ACTIVE"}
            self._end_session()
            session_id = self._new_session_id()
            session = create_session(session_id)
            self.current_session_id = session_id
            self.session_started_at = session["start_time"]
            self.session_active = True
            self.state_machine = DriverStateMachine(self.state_machine.config)
            self.ev_sim.reset_intervention()
            self.latest_telemetry = {}
            return session

    def end_current_session(self) -> dict[str, Any]:
        with self.lock:
            return self._end_session()

    def _end_session(self) -> dict[str, Any]:
        if self.session_active:
            now = time.monotonic()
            timestamp = now + self.clock_offset
            if self.latest_telemetry and now - self.latest_frame_time > 3:
                timestamp = self.latest_telemetry["timestamp"]
            self.state_machine.interrupt(timestamp)
        summary = end_session(self.current_session_id, self._pending_events())
        self.state_machine.completed_events.clear()
        self.session_active = False
        return summary

    def _pending_events(self):
        return [
            (
                self.current_session_id, event.start_time, event.event_type,
                event.duration_sec, event.peak_metric_value, event.description,
                event.vehicle_speed_at_start,
            )
            for event in self.state_machine.completed_events
        ]

    def get_latest_jpeg(self) -> Optional[bytes]:
        with self.lock:
            return self.latest_jpeg

    def get_latest_frame(self) -> tuple[int, Optional[bytes]]:
        with self.lock:
            return self.frame_sequence, self.latest_jpeg

    def monitor_stream(self, delta: int):
        with self.stream_lock:
            self.stream_clients += delta

    def record_stream_delivery(self):
        with self.stream_lock:
            self.stream_deliveries.append(time.monotonic())

    def _performance(self, now: float) -> dict[str, Any]:
        for samples in self.samples.values():
            while samples and samples[0][0] < now - 4:
                samples.popleft()

        def frequency(key):
            samples = self.samples[key]
            span = samples[-1][0] - samples[0][0] if len(samples) > 1 else 0
            return round((len(samples) - 1) / span, 1) if span > 0 else None

        def average(key):
            samples = self.samples[key]
            return round(sum(value for _, value in samples) / len(samples), 1) if samples else None

        with self.frame_ready:
            captures = tuple(self.capture_samples)
        recent = [(stamp, duration) for stamp, duration in captures if abs(now - stamp) <= 4]
        span = recent[-1][0] - recent[0][0] if len(recent) > 1 else 0
        if now - self.resource_sample_at >= 1:
            self.resources = {"cpu_percent_one_core": self.process.cpu_percent(),
                              "rss_mib": round(self.process.memory_info().rss / 1048576, 1)}
            self.resource_sample_at = now
        with self.phone_ready:
            recent_calls = [stamp for stamp in self.phone_calls if now - 4 <= stamp]
        phone_hz = frequency("phone")
        if self.phone_thread is not None:
            span = recent_calls[-1] - recent_calls[0] if len(recent_calls) > 1 else 0
            phone_hz = round((len(recent_calls) - 1) / span, 1) if span > 0 else None
        latencies = sorted(value for _, value in self.samples["processing"])
        with self.stream_lock:
            while self.stream_deliveries and self.stream_deliveries[0] < now - 4:
                self.stream_deliveries.popleft()
            stream_span = self.stream_deliveries[-1] - self.stream_deliveries[0] if len(self.stream_deliveries) > 1 else 0
            stream_rate = round((len(self.stream_deliveries) - 1) / stream_span, 1) if stream_span > 0 else None
            clients = self.stream_clients
        return {
            "capture_fps": (round((len(recent) - 1) / span, 1) if span > 0 else frequency("capture"))
                           if self.performance_source == "webcam" else None,
            "jpeg_fps": frequency("jpeg"), "mjpeg_parts_hz": stream_rate, "stream_clients": clients,
            "dropped_frames": self.dropped_frames, "input_buffer_capacity": 1,
            "processing_p95_ms": round(latencies[min(len(latencies) - 1, int(.95 * len(latencies)))], 1) if latencies else None,
            **self.resources,
            "face_inference_hz": frequency("face"), "phone_inference_hz": phone_hz,
            "processing_ms": average("processing"),
            "camera_read_ms": round(sum(x[1] for x in recent) / len(recent), 1) if recent and self.performance_source == "webcam" else average("read"),
        }

    def get_latest_telemetry(self) -> dict[str, Any]:
        with self.lock:
            snapshot = dict(self.latest_telemetry)
            if snapshot and time.monotonic() - self.latest_frame_time > 3:
                snapshot.update(self._unavailable("stale"))
                snapshot["performance"] = None
            if snapshot:
                snapshot["session_active"] = self.session_active
                snapshot["session_started_at"] = self.session_started_at
                if not self.session_active:
                    snapshot["active_alert"] = None
            return snapshot

    @staticmethod
    def _unavailable(status: str) -> dict[str, Any]:
        return {
            "monitoring_status": status,
            "driver_state": "UNAVAILABLE",
            "alert_message": MONITORING_MESSAGES[status],
            "face_detected": False,
            "ear": None, "mar": None, "pitch": None, "yaw": None, "roll": None,
            "eye_closed_duration": 0, "mouth_open_duration": 0,
            "distraction_duration": 0, "phone_detected": None,
            "phone_confidence": None, "phone_visible_duration": None, "risk_cues": [], "active_alert": None,
            "perclos_pct": None, "raw_signals": None, "signal_validity": None, "phone_near_face": None,
            "raw_ear": None, "raw_mar": None, "raw_yaw": None, "raw_pitch": None, "raw_roll": None,
        }

    def _capture_loop(self):
        self.camera_thread = threading.Thread(target=self._read_frames, name="drivesense-camera", daemon=True)
        self.camera_thread.start()
        consumed = 0
        previous_time = None
        try:
            while self.running:
                with self.frame_ready:
                    self.frame_ready.wait_for(
                        lambda: not self.running or (self.latest_input is not None and self.latest_input[0] != consumed)
                    )
                    if not self.running:
                        break
                    sequence, frame, source, captured, read_ms = self.latest_input
                self.dropped_frames += max(0, sequence - consumed - 1)
                consumed = sequence
                delta = max(.0001, captured - previous_time) if previous_time is not None else .033
                previous_time = captured
                self._process_frame(frame, source, captured, delta, read_ms)
        finally:
            with self.frame_ready:
                self.running = False
                self.frame_ready.notify_all()
            self.camera_thread.join(timeout=3)
            if self.camera_thread.is_alive():
                logger.warning("Camera driver did not return before the shutdown timeout")

    def _read_frames(self):
        cap = None
        retry_at = 0.0
        frame_number = 0
        try:
            while self.running:
                now = time.monotonic()
                frame = None
                read_ms = None
                if self.force_synthetic and cap is not None:
                    cap.release()
                    cap = None
                    retry_at = 0.0
                if not self.force_synthetic:
                    try:
                        if cap is None and now >= retry_at:
                            cap = cv2.VideoCapture(self.camera_index)
                            if cap.isOpened():
                                cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
                                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
                            else:
                                cap.release()
                                cap = None
                                retry_at = now + 2
                        if cap is not None:
                            read_started = time.monotonic()
                            ok, frame = cap.read()
                            read_ms = (time.monotonic() - read_started) * 1000
                            if not ok or frame is None:
                                cap.release()
                                cap = None
                                frame = None
                                retry_at = now + 2
                    except cv2.error:
                        logger.exception("Camera capture failed")
                        if cap is not None:
                            cap.release()
                            cap = None
                        retry_at = now + 2

                source = "webcam"
                if frame is None:
                    source = "synthetic" if self.force_synthetic else "camera_unavailable"
                    frame = generate_synthetic_frame(frame_number)
                    time.sleep(0.033)

                captured = time.monotonic()
                with self.frame_ready:
                    if source == "webcam" and read_ms is not None:
                        self.capture_samples.append((captured, read_ms))
                    elif self.capture_samples:
                        self.capture_samples.clear()
                    self.capture_sequence += 1
                    self.latest_input = (self.capture_sequence, frame, source, captured, read_ms)
                    self.frame_ready.notify()
                frame_number += 1
        finally:
            if cap is not None:
                cap.release()
            with self.frame_ready:
                self.running = False
                self.frame_ready.notify_all()

    def _phone_loop(self):
        while True:
            with self.phone_ready:
                self.phone_ready.wait_for(lambda: not self.running or self.phone_request is not None)
                if not self.running:
                    return
                frame, stamp, confidence, generation = self.phone_request
                self.phone_request = None
            self.phone_detector.conf_threshold = confidence
            self.phone_detector.detect_interval = 1
            count = self.phone_detector.inference_count
            try:
                boxes = self.phone_detector.detect(frame, stamp)
                valid = self.phone_detector.last_inference_ok
            except Exception:
                logger.exception("Phone worker inference failed")
                boxes, valid = [], False
            with self.phone_ready:
                if self.phone_detector.inference_count != count:
                    self.phone_calls.append(time.monotonic())
                if generation == self.phone_generation:
                    self.phone_result = (stamp, boxes, valid)
                self.phone_busy = False

    def _phone_observation(self, frame, now, session_id, config):
        if self.phone_thread is None:
            # Offline single-frame callers use the detector's deterministic frame cadence.
            self.phone_detector.conf_threshold = config["phone_conf_threshold"]
            self.phone_detector.detect_interval = config.get("phone_detect_interval", 4)
            count = self.phone_detector.inference_count
            boxes = self.phone_detector.detect(frame, now)
            if self.phone_detector.inference_count != count:
                self.samples["phone"].append((now, 0))
            return boxes, self.phone_detector.last_inference_ok
        key = (session_id, config["phone_conf_threshold"], config.get("phone_detect_interval", 4))
        with self.phone_ready:
            if self.phone_key != key:
                self.phone_key = key
                self.phone_generation += 1
                self.phone_frames = 0
                self.phone_result = None
            if not self.phone_busy and self.phone_frames >= 0:
                self.phone_request = (frame.copy(), now, key[1], self.phone_generation)
                self.phone_busy = True
                self.phone_frames = -key[2]
                self.phone_ready.notify()
            self.phone_frames += 1
            result = self.phone_result
        if result and result[2] and 0 <= now - result[0] <= .60:
            return result[1], True
        return [], False

    def _invalidate_phone(self):
        if self.phone_thread is None:
            self.phone_detector.reset()
            return
        with self.phone_ready:
            if self.phone_key is not None:
                self.phone_key = None
                self.phone_generation += 1
                self.phone_result = None

    def _process_frame(self, frame, source: str, now: float, delta: float, read_ms: float | None = None):
        processing_started = time.monotonic()
        if self.performance_source != source:
            for samples in self.samples.values():
                samples.clear()
            self.performance_source = source
        if source == "webcam":
            self.samples["capture"].append((now, 0))
            if read_ms is not None:
                self.samples["read"].append((now, read_ms))
            self.samples["face"].append((now, 0))
        with self.lock:
            session_id = self.current_session_id
            config = dict(self.state_machine.config)
        mesh = FaceMeshResult(face_detected=False)
        phone_boxes = []
        status = source
        phone_valid = False
        if source == "webcam":
            try:
                if self.face_detector is not None:
                    mesh = self.face_detector.process(frame, now)
            except Exception:
                status = "detection_failed"
                logger.exception("Face detection failed")
            else:
                status = (mesh.quality or ("ready" if mesh.face_detected else "face_missing")) if self.face_detector is not None else "detection_failed"
                if mesh.face_detected and mesh.rvec is not None and mesh.tvec is not None:
                    phone_boxes, phone_valid = self._phone_observation(frame, now, session_id, config)
                    if status == "ready" and not phone_valid:
                        status = "phone_unavailable"
                elif mesh.face_detected:
                    status = "pose_unavailable"
        if not mesh.face_detected or mesh.rvec is None or mesh.tvec is None:
            self._invalidate_phone()

        timestamp = now + self.clock_offset
        pose_valid = mesh.rvec is not None and mesh.tvec is not None
        near_face = None
        if mesh.bounds and phone_boxes:
            x0, y0, x1, y1 = mesh.bounds
            width, height = x1 - x0, y1 - y0
            near_face = any(
                x0 - .5 * width <= (box["box"][0] + box["box"][2]) / 2 <= x1 + .5 * width
                and y0 <= (box["box"][1] + box["box"][3]) / 2 <= y1 + .65 * height
                for box in phone_boxes if "box" in box
            )

        with self.lock:
            if session_id != self.current_session_id or config != self.state_machine.config:
                return
            machine = self.state_machine
            result = machine.process(
                raw_ear=mesh.ear, raw_mar=mesh.mar,
                pitch=mesh.pitch if pose_valid else None, yaw=mesh.yaw if pose_valid else None,
                roll=mesh.roll if pose_valid else None, phone_detected=bool(phone_boxes) if phone_valid else None,
                vehicle_speed=self.ev_sim.speed_kph, now=timestamp,
            )
            if result["state"] != "UNAVAILABLE":
                self.ev_status = self.ev_sim.update(result["state"], delta_sec=min(delta, .25))
            snapshot = {
                **result,
                "driver_state": result["state"],
                "alert_message": MONITORING_MESSAGES.get(status, result["alert_message"]) if result["state"] == "UNAVAILABLE" else result["alert_message"],
                "monitoring_status": status,
                "face_detected": mesh.face_detected,
                "raw_signals": {"ear": mesh.ear, "mar": mesh.mar, "yaw": mesh.yaw if pose_valid else None,
                                "pitch": mesh.pitch if pose_valid else None, "roll": mesh.roll if pose_valid else None},
                "ear_left": mesh.ear_left, "ear_right": mesh.ear_right,
                "phone_confidence": max((box["confidence"] for box in phone_boxes), default=None),
                "phone_near_face": near_face,
            }
            del snapshot["state"]
            snapshot["active_alert"] = (
                {"event_type": machine.active_event_type, "timestamp": machine.active_event_start,
                 "description": snapshot["alert_message"]}
                if self.session_active and machine.active_event_type else None
            )

            if machine.completed_events:
                if not self.session_active:
                    machine.completed_events.clear()
                elif now - self.last_db_failure >= 1:
                    try:
                        log_events(self._pending_events())
                    except sqlite3.Error:
                        self.last_db_failure = now
                        logger.exception("Event write failed; retaining pending events for the next retry")
                    else:
                        machine.completed_events.clear()
            snapshot["event_storage"] = "retrying" if machine.completed_events and self.session_active else "ready"
            show_mesh, show_pose, show_yolo = self.show_mesh, self.show_pose_axes, self.show_yolo
            ev_status = self.ev_status

        # Encoding never holds the session or telemetry lock.
        interval = 1 / config.get("video_fps_limit", 30)
        jpeg = None
        if now - self.last_jpeg_at >= interval - .003:
            if mesh.face_detected:
                frame = self.face_detector.draw_overlays(frame, mesh, show_mesh=show_mesh, show_pose_axes=show_pose)
            if show_yolo and phone_boxes:
                frame = self.phone_detector.draw_detections(frame, phone_boxes)
            if snapshot["driver_state"] == "UNAVAILABLE":
                cv2.putText(frame, snapshot["alert_message"].replace(" Â· ", " - "), (16, frame.shape[0] - 24),
                            cv2.FONT_HERSHEY_SIMPLEX, .55, (255, 255, 255), 1, cv2.LINE_AA)
            success, encoded = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), config.get("jpeg_quality", 75)])
            if success:
                jpeg = encoded.tobytes()
                self.samples["jpeg"].append((now, 0))
                self.last_jpeg_at = now
        self.samples["processing"].append((now, (time.monotonic() - processing_started) * 1000))
        performance = self._performance(now)
        with self.lock:
            if session_id != self.current_session_id or config != self.state_machine.config:
                return
            if jpeg is not None:
                self.latest_jpeg = jpeg
                self.frame_sequence += 1
            self.latest_frame_time = now
            self.fps = performance["jpeg_fps"] or 0.0
            self.latest_telemetry = {
                **snapshot,
                "timestamp": timestamp,
                "fps": self.fps,
                "session_id": self.current_session_id,
                "source": source,
                "thresholds": {
                    **{key: config[key] for key in ("mar_threshold", "yaw_threshold_deg",
                                                  "pitch_down_threshold_deg", "pitch_up_threshold_deg")},
                    "ear_threshold": result["effective_ear_threshold"],
                },
                "performance": performance,
                "performance_config": {key: config.get(key, fallback) for key, fallback in (
                    ("jpeg_quality", 75), ("video_fps_limit", 30), ("telemetry_hz", 10),
                    ("phone_detect_interval", 4),
                )},
                "modules": {
                    "mediapipe": "available" if getattr(self.face_detector, "landmarker", None) is not None else "unavailable",
                    "yolo": "available" if self.phone_detector.is_loaded else "unavailable",
                },
                "frame_sequence": self.frame_sequence,
                "ev": ev_status,
            }
