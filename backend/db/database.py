from contextlib import closing
import os
import sqlite3
import time
from typing import List, Dict, Any, Optional

DB_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "dms_sessions.db",
)


def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(os.environ.get("DRIVESENSE_DB_PATH", DB_FILE))
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """Create database tables if they do not exist."""
    conn = get_db_connection()
    cursor = conn.cursor()

    # Sessions table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        start_time REAL NOT NULL,
        end_time REAL,
        duration_seconds REAL DEFAULT 0.0,
        safety_score REAL DEFAULT 100.0,
        total_drowsy_events INTEGER DEFAULT 0,
        total_distracted_events INTEGER DEFAULT 0,
        total_critical_events INTEGER DEFAULT 0,
        longest_alert_duration REAL DEFAULT 0.0,
        status TEXT DEFAULT 'ACTIVE'
    )
    """)

    # Events table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        timestamp REAL NOT NULL,
        event_type TEXT NOT NULL,
        duration_sec REAL NOT NULL,
        peak_metric REAL DEFAULT 0.0,
        description TEXT,
        vehicle_speed REAL DEFAULT 0.0,
        FOREIGN KEY (session_id) REFERENCES sessions (id)
    )
    """)

    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_session_time ON events(session_id, timestamp)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_events_time ON events(timestamp)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_sessions_start ON sessions(start_time)")
    conn.commit()
    conn.close()


def create_session(session_id: str) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    start_time = time.time()
    cursor.execute("""
    INSERT INTO sessions (id, start_time, status)
    VALUES (?, ?, 'ACTIVE')
    """, (session_id, start_time))
    conn.commit()
    conn.close()
    return {"id": session_id, "start_time": start_time, "status": "ACTIVE"}


EVENT_INSERT = """
    INSERT INTO events (session_id, timestamp, event_type, duration_sec, peak_metric, description, vehicle_speed)
    VALUES (?, ?, ?, ?, ?, ?, ?)
"""


def log_events(rows):
    with closing(get_db_connection()) as conn, conn:
        conn.executemany(EVENT_INSERT, rows)


def log_event(
    session_id: str,
    event_type: str,
    duration_sec: float,
    peak_metric: float,
    description: str,
    vehicle_speed: float,
    timestamp: Optional[float] = None,
):
    log_events([(
        session_id, timestamp if timestamp is not None else time.time(),
        event_type, duration_sec, peak_metric, description, vehicle_speed,
    )])


def end_session(session_id: str, pending_events=()) -> Dict[str, Any]:
    with closing(get_db_connection()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            return {}
        if row["status"] == "COMPLETED":
            return _completed_summary(dict(row))

        conn.executemany(EVENT_INSERT, pending_events)
        return _finalize_session(conn, session_id, row)


def _finalize_session(conn, session_id, row) -> Dict[str, Any]:
    cursor = conn.cursor()
    end_time = time.time()
    start_time = row["start_time"]
    duration = end_time - start_time

    # Compute summary stats from logged events
    cursor.execute("SELECT event_type, duration_sec FROM events WHERE session_id = ?", (session_id,))
    events = cursor.fetchall()

    drowsy_count = 0
    distracted_count = 0
    critical_count = 0
    longest_alert = 0.0

    for ev in events:
        etype = ev["event_type"]
        dur = ev["duration_sec"]
        longest_alert = max(longest_alert, dur)
        if "CRITICAL" in etype:
            critical_count += 1
        elif "DROWSY" in etype or "YAWN" in etype:
            drowsy_count += 1
        elif "DISTRACTED" in etype or "PHONE" in etype:
            distracted_count += 1

    # Safety Score calculation:
    # 100 base score
    # Deductions: -5 per drowsy event, -4 per distracted event, -15 per critical event
    # Deductions for prolonged duration: -2 per second of longest alert above 2.0s
    penalty = (drowsy_count * 5.0) + (distracted_count * 4.0) + (critical_count * 15.0)
    if longest_alert > 2.0:
        penalty += (longest_alert - 2.0) * 2.0
    safety_score = max(0.0, min(100.0, 100.0 - penalty))

    cursor.execute("""
    UPDATE sessions
    SET end_time = ?, duration_seconds = ?, safety_score = ?,
        total_drowsy_events = ?, total_distracted_events = ?, total_critical_events = ?,
        longest_alert_duration = ?, status = 'COMPLETED'
    WHERE id = ?
    """, (end_time, duration, safety_score, drowsy_count, distracted_count, critical_count, longest_alert, session_id))

    return _completed_summary({
        "id": session_id,
        "start_time": start_time,
        "end_time": end_time,
        "duration_seconds": duration,
        "safety_score": safety_score,
        "total_drowsy_events": drowsy_count,
        "total_distracted_events": distracted_count,
        "total_critical_events": critical_count,
        "longest_alert_duration": longest_alert,
        "status": "COMPLETED",
    })


def _completed_summary(row):
    row["session_id"] = row.pop("id")
    row["safety_score"] = round(row["safety_score"], 1)
    row["longest_alert_duration"] = round(row["longest_alert_duration"], 2)
    return row


def get_session_summary(session_id: str, event_limit: int | None = None) -> Optional[Dict[str, Any]]:
    with closing(get_db_connection()) as conn:
        conn.execute("BEGIN")
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            return None
        session_data = dict(row)
        if event_limit is None:
            events = conn.execute(
                "SELECT * FROM events WHERE session_id = ? ORDER BY timestamp ASC, id ASC",
                (session_id,),
            ).fetchall()
        else:
            session_data["event_count"] = conn.execute(
                "SELECT COUNT(*) FROM events WHERE session_id = ?", (session_id,),
            ).fetchone()[0]
            events = conn.execute(
                "SELECT * FROM events WHERE session_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?",
                (session_id, event_limit),
            ).fetchall()[::-1]
        session_data["events"] = [dict(event) for event in events]
        return session_data


def list_sessions(limit: int = 20) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM sessions ORDER BY start_time DESC LIMIT ?", (limit,))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows
