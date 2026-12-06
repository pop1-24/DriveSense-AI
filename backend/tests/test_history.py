import csv
import io
import os
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.db.database import get_db_connection, init_db, log_event
from backend.main import app


class TestHistory(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {"DRIVESENSE_DB_PATH": str(Path(root) / "test.db")}))
        self.now = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)
        self.enterContext(patch("backend.history.utc_now", return_value=self.now))
        init_db()
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_empty_analytics(self):
        data = self.client.get("/api/analytics").json()
        self.assertEqual(data["totals"]["sessions"], 0)
        self.assertIsNone(data["average_event_seconds"])
        self.assertEqual(self.client.get("/api/analytics?range=custom").status_code, 422)

    def test_custom_range_pagination_severity_and_safe_csv(self):
        now = self.now.timestamp()
        with closing(get_db_connection()) as conn, conn:
            conn.execute("INSERT INTO sessions (id,start_time,status,duration_seconds,safety_score) VALUES ('session-a',?,'COMPLETED',120,75)", (now - 30,))
        log_event("session-a", "DROWSY_YAWN", 3.5, .9, " =1+1, quoted", 0, now - 25)
        log_event("session-a", "CRITICAL_DROWSY", 9, .15, "Critical", 5, now - 20)
        log_event("session-a", "DISTRACTED_PHONE", 17, .8, "Older", 0, now - 2 * 86400)
        date = "range=custom&start=2026-12-06&end=2026-12-06"
        data = self.client.get("/api/analytics?" + date).json()
        self.assertEqual(data["totals"]["sessions"], 1)
        self.assertEqual(data["average_event_seconds"], 6.25)
        self.assertEqual(data["longest_event_seconds"], 9)
        self.assertEqual(data["severity_counts"], {"critical": 1, "warning": 1})
        data = self.client.get("/api/history/events?limit=1&page=2&sort=longest&" + date).json()
        self.assertEqual(data["total"], 2)
        self.assertEqual(data["items"][0]["event_type"], "DROWSY_YAWN")
        query = "?severity=warning&q=quoted&event_type=DROWSY_YAWN&session=session-a&" + date
        exported = self.client.get("/api/history/events/csv" + query)
        rows = list(csv.DictReader(io.StringIO(exported.text)))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["description"], "' =1+1, quoted")
        self.assertTrue(rows[0]["timestamp_utc"].endswith("+00:00"))
        sessions = self.client.get("/api/history/sessions?" + date).json()["items"]
        self.assertEqual(sessions[0]["event_count"], 3)
