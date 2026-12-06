import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend.main import app
from backend.vision.face_mesh import FaceMeshResult


class TestAPI(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {
            "DRIVESENSE_DB_PATH": str(Path(temp) / "sessions.db"),
            "DRIVESENSE_SYNTHETIC": "1",
        }))
        face = self.enterContext(patch("backend.streamer.FaceMeshDetector"))
        face.return_value.process.return_value = FaceMeshResult(face_detected=False)
        self.enterContext(patch("backend.streamer.PhoneDetector"))
        self.client = self.enterContext(TestClient(app))

    def test_websocket_synthetic_preview_is_unavailable(self):
        with self.client.websocket_connect("/ws/telemetry") as websocket:
            packet = websocket.receive_json()
        self.assertEqual(packet["source"], "synthetic")
        self.assertEqual(packet["driver_state"], "UNAVAILABLE")
        self.assertIsNone(packet["ear"])
        self.assertIsNone(packet["phone_detected"])

    def test_cross_site_and_untrusted_host_are_rejected(self):
        from starlette.websockets import WebSocketDisconnect

        self.assertEqual(self.client.post("/api/ev/reset", headers={"Origin": "https://foreign.example"}).status_code, 403)
        self.assertEqual(self.client.get("/video_feed", headers={"Host": "foreign.example"}).status_code, 400)
        response = self.client.get("/", headers={"Origin": "http://127.0.0.1:15177"})
        self.assertEqual(response.headers.get("access-control-allow-origin"), "http://127.0.0.1:15177")
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect("/ws/telemetry", headers={"Origin": "https://foreign.example"}):
                self.fail("Cross-site WebSocket accepted")

    def test_failed_face_model_leaves_preview_and_health_available(self):
        import numpy as np
        from backend.streamer import VisionStreamer
        import time

        with patch("backend.streamer.FaceMeshDetector", side_effect=RuntimeError("fixture model failure")):
            with self.assertLogs("backend.streamer", level="ERROR"):
                worker = VisionStreamer()
        self.addCleanup(worker.stop)
        worker._process_frame(np.zeros((48, 64, 3), dtype=np.uint8), "webcam", time.monotonic(), .04)
        packet = worker.get_latest_telemetry()
        self.assertEqual(packet["driver_state"], "UNAVAILABLE")
        self.assertEqual(packet["monitoring_status"], "detection_failed")
        self.assertEqual(packet["modules"]["mediapipe"], "unavailable")

    def test_health_check(self):
        resp = self.client.get("/")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "online")
        self.assertIn("active_session", data)

    def test_config_get_and_post(self):
        # GET config
        resp = self.client.get("/api/config")
        self.assertEqual(resp.status_code, 200)
        cfg = resp.json()
        self.assertIn("ear_threshold", cfg)

        # POST config update
        update_resp = self.client.post("/api/config", json={"ear_threshold": 0.25})
        self.assertEqual(update_resp.status_code, 200)
        new_cfg = update_resp.json()
        self.assertEqual(new_cfg["config"]["ear_threshold"], 0.25)

    def test_ev_reset(self):
        resp = self.client.post("/api/ev/reset")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "reset")
        self.assertIn("ev", data)

    def test_toggles(self):
        resp = self.client.post("/api/toggles", json={"show_mesh": False, "show_pose_axes": True})
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertFalse(data["show_mesh"])
        self.assertTrue(data["show_pose_axes"])

    def test_resume_only_and_bounded_session_summary(self):
        from backend.db.database import log_event

        first = self.client.post("/api/session/start?resume_only=true").json()["id"]
        self.assertEqual(self.client.post("/api/session/start?resume_only=true").json()["id"], first)
        for timestamp in [1, 2, 3]:
            log_event(first, "DROWSY_YAWN", 1.0, 0.7, "Temporary fixture", 0, timestamp)
        response = self.client.get(f"/api/session/{first}/summary?event_limit=2")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["event_count"], 3)
        self.assertEqual([item["timestamp"] for item in response.json()["events"]], [2, 3])
        self.assertEqual(len(self.client.get(f"/api/session/{first}/summary").json()["events"]), 3)


    def test_session_lifecycle(self):
        # Start new session
        resp_start = self.client.post("/api/session/start")
        self.assertEqual(resp_start.status_code, 200)
        session_id = resp_start.json()["id"]

        # End session
        resp_end = self.client.post("/api/session/end")
        self.assertEqual(resp_end.status_code, 200)
        summary = resp_end.json()
        self.assertIn("safety_score", summary)
        self.assertIn("total_drowsy_events", summary)

        # History
        resp_hist = self.client.get("/api/session/history")
        self.assertEqual(resp_hist.status_code, 200)
        history = resp_hist.json()
        self.assertIn(session_id, [row['id'] for row in history])
        self.assertEqual(self.client.post('/api/session/end').json(), summary)
        self.assertEqual(self.client.get(f'/api/session/{session_id}/summary').json()['events'], [])


if __name__ == "__main__":
    unittest.main()
