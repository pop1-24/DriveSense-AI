import os
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from threading import Lock
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from backend.db.database import get_db_connection, init_db, log_event
from backend.main import app


class TestDashboard(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(directory) / "overview.db"
        self.enterContext(patch.dict(os.environ, {"DRIVESENSE_DB_PATH": str(self.path)}))
        self.now = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)
        self.enterContext(patch("backend.dashboard.utc_now", return_value=self.now))
        init_db()
        # The endpoints are read-only. Skip the capture lifespan to test a genuinely empty database.
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_empty_database_and_invalid_range(self):
        response = self.client.get("/api/dashboard/overview?range=today")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["totals"]["sessions"], 0)
        self.assertIsNone(data["totals"]["average_safety_score"])
        self.assertEqual(data["distribution"], [])
        self.assertEqual(len(data["buckets"]), 13)
        self.assertEqual(self.client.get("/api/dashboard/overview?range=invalid").status_code, 422)

    def test_populated_ranges_counts_and_score(self):
        stamp = self.now.timestamp()
        with closing(get_db_connection()) as conn, conn:
            conn.executemany(
                "INSERT INTO sessions (id,start_time,duration_seconds,safety_score,status) VALUES (?,?,?,?,?)",
                [("recent", stamp - 3600, 360, 75, "COMPLETED"),
                 ("open", stamp - 1800, 0, 100, "ACTIVE"),
                 ("old", stamp - 10 * 86400, 120, 90, "COMPLETED")],
            )
        for event_type, original, ago in (
            ("DROWSY_YAWN", "recent", 3500), ("DISTRACTED_HEAD_POSE", "recent", 3400),
            ("DISTRACTED_PHONE", "recent", 3300), ("CRITICAL_HIGH_SPEED_DROWSY", "recent", 3200),
            ("DROWSY_EYES", "old", 10 * 86400),
            ("DROWSY_EYES", "old", 0),  # The reporting end is exclusive.
        ):
            log_event(original, event_type, 1, 0, "Fixture", 0, stamp - ago)

        before = self.path.read_bytes()
        data = self.client.get("/api/dashboard/overview?range=7d").json()
        self.assertEqual(data["totals"], dict(sessions=2, completed_sessions=1,
            session_seconds=360, drowsiness=1, distraction=2, critical=1,
            average_safety_score=75, scored_sessions=1))
        self.assertEqual(len(data["buckets"]), 7)
        self.assertEqual(data["buckets"][-1]["alerts"], 4)
        self.assertEqual(data["recent_events"][0]["severity"], "critical")
        self.assertIsNone(data["recent_sessions"][0]["duration_seconds"])
        self.assertEqual(sum(row["count"] for row in data["distribution"]), 4)
        month = self.client.get("/api/dashboard/overview?range=30d").json()
        self.assertEqual(month["totals"]["drowsiness"], 2)
        self.assertEqual(month["totals"]["session_seconds"], 480)
        all_time = self.client.get("/api/dashboard/overview?range=all").json()
        self.assertEqual(all_time["bucket_unit"], "month")
        self.assertEqual(all_time["totals"]["average_safety_score"], 82.5)
        self.assertEqual(self.path.read_bytes(), before)

    def test_verified_status_and_database_failure(self):
        worker = SimpleNamespace(running=True, lock=Lock(), session_active=False, current_session_id="fixture",
            face_detector=SimpleNamespace(landmarker=object()), phone_detector=SimpleNamespace(is_loaded=False),
            get_latest_telemetry=Mock(return_value={"source": "webcam", "monitoring_status": "face_missing"}))
        with patch.object(app.state, "dashboard_worker", worker, create=True):
            status = self.client.get("/api/dashboard/status").json()
            self.assertEqual(status["database"], "available")
            self.assertEqual(status["camera"], "active")
            self.assertEqual(status["mediapipe"], "available")
            self.assertEqual(status["yolo"], "unavailable")
            self.assertEqual(status["session"], "inactive")
            worker.get_latest_telemetry.return_value["monitoring_status"] = "stale"
            self.assertEqual(self.client.get("/api/dashboard/status").json()["camera"], "unknown")
        missing = self.path.with_name("missing.db")
        with patch.dict(os.environ, {"DRIVESENSE_DB_PATH": str(missing)}):
            self.assertEqual(self.client.get("/api/dashboard/overview").status_code, 503)
            self.assertEqual(self.client.get("/api/dashboard/status").json()["database"], "unavailable")
            self.assertFalse(missing.exists())
