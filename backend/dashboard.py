"""Read-only queries and response contracts for the overview dashboard."""
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from backend.db.database import DB_FILE

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])
DateRange = Literal["today", "7d", "30d", "all"]
ComponentStatus = Literal["available", "active", "inactive", "unavailable", "unknown"]


class Totals(BaseModel):
    sessions: int
    completed_sessions: int
    session_seconds: float
    drowsiness: int
    distraction: int
    critical: int
    average_safety_score: float | None
    scored_sessions: int


class Bucket(BaseModel):
    period: str
    sessions: int = 0
    session_seconds: float = 0
    drowsiness: int = 0
    distraction: int = 0
    critical: int = 0
    alerts: int = 0
    average_safety_score: float | None = None


class AlertCount(BaseModel):
    event_type: str
    count: int


class SessionRow(BaseModel):
    id: str
    start_time: float
    duration_seconds: float | None
    status: str


class EventRow(BaseModel):
    id: int
    timestamp: float
    event_type: str
    description: str
    severity: Literal["warning", "critical", "unknown"]


class Overview(BaseModel):
    range: DateRange | Literal["custom"]
    bucket_unit: Literal["hour", "day", "month"]
    totals: Totals
    buckets: list[Bucket]
    distribution: list[AlertCount]
    recent_sessions: list[SessionRow]
    recent_events: list[EventRow]


class SystemStatus(BaseModel):
    database: ComponentStatus
    camera: ComponentStatus
    mediapipe: ComponentStatus
    yolo: ComponentStatus
    session: ComponentStatus
    session_id: str | None


def read_database():
    path = Path(os.environ.get("DRIVESENSE_DB_PATH", DB_FILE)).resolve()
    conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)
    conn.row_factory = sqlite3.Row
    return conn


def utc_now():
    return datetime.now(timezone.utc)


# Buckets follow the saved session summary policy. Critical is a separate count.
CATEGORY_SQL = """CASE
    WHEN instr(event_type, 'CRITICAL') > 0 THEN 'critical'
    WHEN instr(event_type, 'DROWSY') > 0 OR instr(event_type, 'YAWN') > 0 THEN 'drowsiness'
    WHEN instr(event_type, 'DISTRACTED') > 0 OR instr(event_type, 'PHONE') > 0 THEN 'distraction'
    ELSE 'other' END"""


def overview(conn: sqlite3.Connection, date_range: DateRange | Literal["custom"], now: datetime, custom_start: datetime | None = None) -> Overview:
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    days = {"today": 1, "7d": 7, "30d": 30}
    start = custom_start if date_range == "custom" else (midnight - timedelta(days=days[date_range] - 1) if date_range != "all" else None)
    lower = start.timestamp() if start else 0
    bounds = (lower, now.timestamp())
    unit = "hour" if date_range == "today" else "month" if date_range == "all" or (date_range == "custom" and start and (now - start).days > 90) else "day"
    fmt = {"hour": "%Y-%m-%dT%H:00:00Z", "day": "%Y-%m-%d", "month": "%Y-%m-01"}[unit]
    session_query = """
        COUNT(*) AS sessions,
        COUNT(CASE WHEN status='COMPLETED' THEN 1 END) AS completed_sessions,
        COALESCE(SUM(CASE WHEN status='COMPLETED' THEN duration_seconds END), 0) AS session_seconds,
        ROUND(AVG(CASE WHEN status='COMPLETED' THEN safety_score END), 1) AS average_safety_score,
        COUNT(CASE WHEN status='COMPLETED' THEN safety_score END) AS scored_sessions
    """
    session_filter = "start_time >= ? AND start_time < ?"
    event_filter = "timestamp >= ? AND timestamp < ?"
    totals = dict(conn.execute(f"SELECT {session_query} FROM sessions WHERE {session_filter}", bounds).fetchone())
    totals.update(drowsiness=0, distraction=0, critical=0)
    distribution = []
    for row in conn.execute(f"""
        SELECT event_type, {CATEGORY_SQL} AS category, COUNT(*) AS count FROM events
        WHERE {event_filter} GROUP BY event_type ORDER BY count DESC, event_type
    """, bounds):
        distribution.append(AlertCount(event_type=row["event_type"], count=row["count"]))
        if row["category"] != "other":
            totals[row["category"]] += row["count"]

    buckets: dict[str, Bucket] = {}
    if start and unit != "month":
        step = timedelta(hours=1) if unit == "hour" else timedelta(days=1)
        while start <= now:
            period = start.strftime(fmt)
            buckets[period] = Bucket(period=period)
            start += step

    for row in conn.execute(f"""
        SELECT strftime(?, start_time, 'unixepoch') AS period, {session_query}
        FROM sessions WHERE {session_filter} GROUP BY period
    """, (fmt, *bounds)):
        bucket = buckets.setdefault(row["period"], Bucket(period=row["period"]))
        bucket.sessions = row["sessions"]
        bucket.session_seconds = row["session_seconds"]
        bucket.average_safety_score = row["average_safety_score"]

    for row in conn.execute(f"""
        SELECT strftime(?, timestamp, 'unixepoch') AS period, {CATEGORY_SQL} AS category,
               COUNT(*) AS count FROM events WHERE {event_filter} GROUP BY period, category
    """, (fmt, *bounds)):
        bucket = buckets.setdefault(row["period"], Bucket(period=row["period"]))
        category = row["category"]
        if category != "other":
            setattr(bucket, category, row["count"])
        bucket.alerts += row["count"]

    sessions = conn.execute(f"""
        SELECT id, start_time, status,
               CASE WHEN status='COMPLETED' THEN duration_seconds END AS duration_seconds
        FROM sessions WHERE {session_filter} ORDER BY start_time DESC, id DESC LIMIT 5
    """, bounds)
    events = conn.execute(f"""
        SELECT id, timestamp, event_type, description,
               CASE {CATEGORY_SQL} WHEN 'critical' THEN 'critical' WHEN 'other' THEN 'unknown'
                    ELSE 'warning' END AS severity
        FROM events WHERE {event_filter} ORDER BY timestamp DESC, id DESC LIMIT 8
    """, bounds)
    return Overview(
        range=date_range, bucket_unit=unit, totals=Totals(**totals),
        buckets=[buckets[key] for key in sorted(buckets)], distribution=distribution,
        recent_sessions=[SessionRow(**dict(row)) for row in sessions],
        recent_events=[EventRow(**dict(row)) for row in events],
    )


@router.get("/overview", response_model=Overview)
def get_overview(date_range: DateRange = Query("7d", alias="range")):
    try:
        with closing(read_database()) as conn:
            conn.execute("BEGIN")
            return overview(conn, date_range, utc_now())
    except sqlite3.Error as error:
        raise HTTPException(503, "Session data is unavailable.") from error


@router.get("/status", response_model=SystemStatus)
def get_status(request: Request):
    database: ComponentStatus = "available"
    try:
        with closing(read_database()) as conn:
            conn.execute("SELECT id FROM sessions LIMIT 1").fetchone()
            conn.execute("SELECT id FROM events LIMIT 1").fetchone()
    except sqlite3.Error:
        database = "unavailable"

    worker = getattr(request.app.state, "dashboard_worker", None)
    if worker is None:
        return SystemStatus(database=database, camera="unknown", mediapipe="unknown",
                            yolo="unknown", session="unknown", session_id=None)

    packet = worker.get_latest_telemetry()
    camera: ComponentStatus = "unknown"
    if not worker.running:
        camera = "inactive"
    elif packet.get("monitoring_status") != "stale":
        camera = {"webcam": "active", "camera_unavailable": "unavailable",
                  "synthetic": "inactive"}.get(packet.get("source"), "unknown")
    with worker.lock:
        session_active = worker.session_active
        session_id = worker.current_session_id

    return SystemStatus(
        database=database, camera=camera,
        mediapipe="available" if getattr(worker.face_detector, "landmarker", None) is not None else "unavailable",
        yolo="available" if worker.phone_detector.is_loaded else "unavailable",
        session="active" if session_active else "inactive", session_id=session_id,
    )
