import asyncio
import os
import re

import torch
from contextlib import asynccontextmanager
from typing import Dict, Any, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.datastructures import Headers
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel

from backend.db.database import (
    init_db,
    get_session_summary,
    list_sessions,
)
from backend.streamer import VisionStreamer
from backend.dashboard import router as dashboard_router
from backend.history import router as history_router
from backend.evaluation import router as evaluation_router, stop_evaluations
from backend.settings import ConfigUpdateRequest, apply_settings, load_settings, router as settings_router, update_thresholds

streamer: Optional[VisionStreamer] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global streamer
    init_db()
    torch.set_num_threads(min(4, torch.get_num_threads()))
    streamer = VisionStreamer(camera_index=0)
    try:
        apply_settings(streamer, load_settings())
        streamer.start()
        app.state.dashboard_worker = streamer
        yield
    finally:
        app.state.dashboard_worker = None
        await asyncio.to_thread(stop_evaluations)
        await asyncio.to_thread(streamer.stop)
        streamer = None


app = FastAPI(
    title="DriveSense AI Driver Monitoring API",
    description="Software DMS with Face Mesh, YOLOv8n Phone Detection, and Simulated EV Telemetry",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(dashboard_router)
app.include_router(history_router)
app.include_router(settings_router)
app.include_router(evaluation_router)

def configured_values(key: str) -> list[str]:
    return [value.strip() for value in os.environ.get(key, "").split(",") if value.strip()]


LOCAL_ORIGIN = r"https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?"
extra_origins = configured_values("DRIVESENSE_ALLOWED_ORIGINS")


def origin_allowed(origin: str | None) -> bool:
    return origin is None or origin in extra_origins or re.fullmatch(LOCAL_ORIGIN, origin) is not None


class LocalOriginMiddleware:
    """Check browser origins without wrapping or buffering streaming responses."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and not origin_allowed(Headers(scope=scope).get("origin")):
            response = JSONResponse({"detail": "Request origin is not allowed."}, status_code=403)
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)


app.add_middleware(LocalOriginMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=extra_origins,
    allow_origin_regex=LOCAL_ORIGIN,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["127.0.0.1", "localhost", "testserver", *configured_values("DRIVESENSE_ALLOWED_HOSTS")],
)


# Pydantic models for configuration
class ToggleRequest(BaseModel):
    show_mesh: Optional[bool] = None
    show_pose_axes: Optional[bool] = None
    show_yolo: Optional[bool] = None
    force_synthetic: Optional[bool] = None


@app.get("/")
def health_check():
    return {
        "status": "online",
        "service": "DriveSense AI Driver Monitoring",
        "active_session": streamer.current_session_id,
        "fps": streamer.fps,
        "monitoring_status": streamer.get_latest_telemetry().get("monitoring_status", "starting"),
    }


async def mjpeg_frame_generator():
    """Generates multipart MJPEG stream from the vision worker thread."""
    worker = streamer
    previous = -1
    worker.monitor_stream(1)
    try:
        while True:
            sequence, frame_bytes = worker.get_latest_frame()
            if frame_bytes is not None and sequence != previous:
                previous = sequence
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    + f"X-Frame-Sequence: {sequence}\r\n\r\n".encode("ascii") + frame_bytes + b"\r\n"
                )
                worker.record_stream_delivery()
            await asyncio.sleep(0.012)
    finally:
        worker.monitor_stream(-1)


@app.get("/video_feed")
def video_feed():
    """MJPEG live camera stream endpoint."""
    return StreamingResponse(
        mjpeg_frame_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


@app.websocket("/ws/telemetry")
async def websocket_telemetry_endpoint(websocket: WebSocket):
    """
    WebSocket endpoint streaming live biometrics, state, and simulated EV telemetry.
    """
    if not origin_allowed(websocket.headers.get("origin")):
        await websocket.close(code=1008)
        return
    await websocket.accept()
    worker = streamer
    try:
        while True:
            telemetry = worker.get_latest_telemetry()
            delay = 1 / worker.state_machine.config.get("telemetry_hz", 10)
            if telemetry:
                await asyncio.wait_for(websocket.send_json(telemetry), timeout=2)
            try:
                message = await asyncio.wait_for(websocket.receive(), timeout=delay)
                if message["type"] == "websocket.disconnect":
                    return
            except TimeoutError:
                continue
    except (WebSocketDisconnect, OSError, TimeoutError):
        pass


@app.post("/api/session/start")
def start_session(resume_only: bool = False):
    """Start a fresh driving session."""
    session = streamer.start_new_session(resume_only=resume_only)
    return session


@app.post("/api/session/end")
def end_session():
    """End the current session and calculate final safety score and metrics."""
    summary = streamer.end_current_session()
    return summary


@app.get("/api/session/current")
def get_current_session():
    """Get status of the currently active session."""
    telemetry = streamer.get_latest_telemetry()
    return {
        "session_id": streamer.current_session_id,
        "latest_telemetry": telemetry,
    }


@app.get("/api/session/{session_id}/summary")
def get_session_details(session_id: str, event_limit: Optional[int] = Query(None, ge=1, le=200)):
    """Fetch complete summary analytics for a given session."""
    summary = get_session_summary(session_id, event_limit=event_limit)
    if not summary:
        raise HTTPException(status_code=404, detail="Session not found")
    return summary


@app.get("/api/session/history")
def get_session_history(limit: int = 15):
    """List recent driver sessions."""
    return list_sessions(limit=limit)


@app.get("/api/config")
def get_config():
    """Retrieve current detection thresholds."""
    return streamer.state_machine.config


@app.post("/api/config")
def update_config(req: ConfigUpdateRequest):
    """Dynamically adjust detection thresholds."""
    return {"status": "updated", "config": update_thresholds(streamer, req)}


@app.post("/api/toggles")
def update_toggles(req: ToggleRequest):
    """Toggle camera overlays and synthetic mode."""
    if req.show_mesh is not None:
        streamer.show_mesh = req.show_mesh
    if req.show_pose_axes is not None:
        streamer.show_pose_axes = req.show_pose_axes
    if req.show_yolo is not None:
        streamer.show_yolo = req.show_yolo
    if req.force_synthetic is not None:
        streamer.force_synthetic = req.force_synthetic
    return {
        "show_mesh": streamer.show_mesh,
        "show_pose_axes": streamer.show_pose_axes,
        "show_yolo": streamer.show_yolo,
        "force_synthetic": streamer.force_synthetic,
    }


@app.post("/api/ev/reset")
def reset_ev():
    """Driver manual takeover: resets autonomous emergency braking and resumes cruise."""
    with streamer.lock:
        streamer.ev_sim.reset_intervention()
        return {"status": "reset", "ev": streamer.ev_sim.update("NORMAL", delta_sec=0)}
