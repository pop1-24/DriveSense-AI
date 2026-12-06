"""Isolated Windows benchmark using a fixed 25 Hz frame source and real face/phone model calls."""
import argparse
import json
import os
import platform
import re
import statistics
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import cv2
import httpx
import numpy as np
import psutil
import uvicorn
from websockets.sync.client import connect

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=18107)
parser.add_argument("--seconds", type=float, default=6)
args = parser.parse_args()
image = np.zeros((480, 640, 3), dtype=np.uint8)
face_calls = []
phone_calls = []
reads = 0

class FrameSource:
    def __init__(self, index): pass
    def isOpened(self): return True
    def set(self, *args): return True
    def release(self): pass
    def read(self):
        global reads
        time.sleep(.04)
        reads += 1
        return True, image.copy()

def rate(count, elapsed):
    return round(count / elapsed, 1)

def latency(values):
    if not values:
        return None
    ordered = sorted(values)
    return dict(mean=round(statistics.mean(ordered), 2), p95=round(ordered[min(len(ordered)-1, int(.95*len(ordered)))], 2))

with tempfile.TemporaryDirectory(prefix="drivesense-benchmark-") as directory:
    os.environ.update(DRIVESENSE_DB_PATH=str(Path(directory)/"bench.db"), DRIVESENSE_SYNTHETIC="0",
                      DRIVESENSE_SETTINGS_PATH=str(Path(directory)/"bench.settings.json"))
    import backend.main as main
    from backend.vision.face_mesh import FaceMeshResult, FaceMeshDetector
    from backend.vision.detector import PhoneDetector
    original_face = FaceMeshDetector.process
    original_phone = PhoneDetector.detect

    def measured_face(detector, frame, *args, **kwargs):
        start = time.perf_counter()
        original_face(detector, frame, *args, **kwargs)
        face_calls.append((time.perf_counter(), (time.perf_counter()-start)*1000))
        return FaceMeshResult(face_detected=True, ear=.30, mar=.20,
                              rvec=np.zeros(3), tvec=np.ones(3))

    def measured_phone(detector, frame, *args, **kwargs):
        count = detector.inference_count
        start = time.perf_counter()
        result = original_phone(detector, frame, *args, **kwargs)
        if detector.inference_count != count:
            phone_calls.append((time.perf_counter(), (time.perf_counter()-start)*1000))
        return result

    base = f"http://127.0.0.1:{args.port}"
    ws_url = base.replace("http","ws")+"/ws/telemetry"
    proc = psutil.Process()

    def telemetry():
        frames, count = set(), 0
        with connect(ws_url, open_timeout=4, proxy=None) as socket:
            start = time.perf_counter()
            while time.perf_counter() - start < args.seconds:
                data = json.loads(socket.recv(timeout=4))
                frames.add(data.get("frame_sequence",data["timestamp"]))
                count += 1
        elapsed = time.perf_counter()-start
        return {"distinct_fps":rate(len(frames),elapsed),"messages_hz":rate(count,elapsed),"reported":data.get("performance")}

    def mjpeg():
        buffer, frames, parts = b"", set(), 0
        start = time.perf_counter()
        with httpx.stream("GET",base+"/video_feed",timeout=5,trust_env=False) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes():
                buffer += chunk
                segments = buffer.split(b"--frame\r\n")
                buffer = segments.pop()
                for segment in segments:
                    match = re.search(rb"X-Frame-Sequence: (\d+)",segment[:100])
                    if match:
                        frames.add(match.group(1))
                        parts += 1
                if time.perf_counter()-start >= args.seconds:
                    break
        return {"delivery_fps":rate(parts,time.perf_counter()-start),"distinct_sequences":len(frames),"parts":parts}

    server = uvicorn.Server(uvicorn.Config(main.app,host="127.0.0.1",port=args.port,log_level="warning",timeout_graceful_shutdown=3))
    worker = threading.Thread(target=server.run,daemon=True)
    with patch("backend.streamer.cv2.VideoCapture",FrameSource), patch.object(FaceMeshDetector,"process",measured_face), patch.object(PhoneDetector,"detect",measured_phone):
        startup = time.perf_counter()
        worker.start()
        try:
            until = time.monotonic()+25
            while time.monotonic() < until:
                try:
                    if httpx.get(base+"/",timeout=1,trust_env=False).is_success:
                        break
                except httpx.HTTPError:
                    time.sleep(.15)
            assert server.started, "server did not start"
            startup_ms = round((time.perf_counter()-startup)*1000)
            time.sleep(2)
            capture_start = reads
            start = time.perf_counter()
            cpu_start = sum(proc.cpu_times()[:2])
            with ThreadPoolExecutor(2) as pool:
                ws = pool.submit(telemetry)
                video = pool.submit(mjpeg)
                ws_result, video_result = ws.result(), video.result()
            end = time.perf_counter()
            face = [ms for stamp,ms in face_calls if start <= stamp <= end]
            phone = [ms for stamp,ms in phone_calls if start <= stamp <= end]
            result = dict(system=platform.platform(), logical_cpus=psutil.cpu_count(), opencv=cv2.__version__,
                          model_and_startup_ms=startup_ms, capture_fps=rate(reads-capture_start,end-start),
                          face_inference_fps=rate(len(face),end-start), phone_inference_fps=rate(len(phone),end-start),
                          face_latency_ms=latency(face),phone_latency_ms=latency(phone),
                          cpu_percent_one_core=round((sum(proc.cpu_times()[:2])-cpu_start)*100/(end-start),1),
                          rss_mib=round(proc.memory_info().rss/1048576,1), telemetry=ws_result,mjpeg=video_result)
            print("BENCHMARK "+json.dumps(result),flush=True)
        finally:
            server.should_exit=True
            worker.join(12)
            assert not worker.is_alive()
