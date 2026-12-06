import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np
from fastapi.testclient import TestClient

from backend.evaluation_metrics import LABELS, evaluate_predictions, parse_annotations
from backend.main import app
from backend.settings import load_settings
from backend.vision.state_machine import DriverStateMachine


class TestEvaluationAndSettings(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, {
            "DRIVESENSE_SETTINGS_PATH": str(self.root / "settings.json"),
            "DRIVESENSE_DB_PATH": str(self.root / "unused.db"),
        }))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_interval_validation_and_overlapping_metrics(self):
        text = "start_sec,end_sec,label\n0,1,eye_closure\n0,1,phone_presence\n1,2,normal\n"
        annotations = parse_annotations(text)
        base = dict.fromkeys(LABELS, False)
        samples = [
            {"time_sec": .5, "predictions": {**base, "eye_closure": True, "phone_presence": True}},
            {"time_sec": 1.5, "predictions": {**base, "normal": True, "phone_presence": None}},
            {"time_sec": 3, "predictions": base},
        ]
        metrics = evaluate_predictions(samples, annotations)
        self.assertEqual(metrics["labelled_frames"], 2)
        self.assertEqual(metrics["fully_comparable_frames"], 1)
        self.assertEqual(metrics["exact_match_accuracy"], 1)
        self.assertEqual(metrics["micro"]["samples"], 9)
        self.assertEqual(metrics["categories"]["phone_presence"]["tp"], 1)
        self.assertIsNone(metrics["categories"]["phone_presence"]["false_positive_rate"])
        self.assertEqual(evaluate_predictions(samples, [])["status"], "not_evaluated")
        for bad in ("start_sec,end_sec,label\n0,nan,normal", text + "0,2,normal\n",
                    "start_sec,end_sec,label\n-1,1,phone_presence", "bogus\n"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                parse_annotations(bad)

    def test_settings_validation_and_atomic_persistence(self):
        worker = SimpleNamespace(lock=threading.Lock(), state_machine=DriverStateMachine(),
                                 show_mesh=True, show_pose_axes=True, show_yolo=True)
        with patch.object(app.state, "dashboard_worker", worker, create=True):
            body = {"config": {"ear_threshold": .27, "phone_conf_threshold": .55,
                               "phone_detect_interval": 7}, "show_mesh": False}
            self.assertEqual(self.client.put("/api/settings", json=body).status_code, 200)
            self.assertFalse(worker.show_mesh)
            self.assertEqual(worker.state_machine.config["phone_conf_threshold"], .55)
            self.assertEqual(load_settings().config.phone_detect_interval, 7)
            before = (self.root / "settings.json").read_bytes()
            for config in ({"phone_detect_interval": 0}, {"ear_threshold": -1},
                           {"ear_time_threshold_sec": 9, "ear_critical_time_sec": 2}):
                self.assertEqual(self.client.put("/api/settings", json={"config": config}).status_code, 422)
                self.assertEqual((self.root / "settings.json").read_bytes(), before)
                self.assertEqual(worker.state_machine.config["ear_threshold"], .27)

    def test_running_job_cancels_and_removes_temporary_video(self):
        entered = threading.Event()
        observed = []

        def controlled_replay(job, path):
            observed.append(path)
            entered.set()
            if not job.cancel.wait(5):
                raise ValueError("Cancellation test timed out.")
            return None

        with patch("backend.evaluation.replay", side_effect=controlled_replay):
            job = self.client.post("/api/evaluation/jobs", json={"filename":"test.avi","size":4}).json()
            url = f"/api/evaluation/jobs/{job['id']}"
            self.assertEqual(self.client.put(url+"/video",content=b"test").status_code,202)
            self.assertTrue(entered.wait(5))
            self.assertTrue(observed[0].is_file())
            self.assertEqual(self.client.delete(url).json()["state"],"cancelling")
            until = time.monotonic() + 5
            while time.monotonic() < until:
                if self.client.get(url).json()["state"] == "cancelled" and not observed[0].exists():
                    break
                time.sleep(.025)
            self.assertEqual(self.client.get(url).json()["state"],"cancelled")
            self.assertFalse(observed[0].parent.exists())


    def test_video_validation_cancellation_and_real_offline_decode(self):
        malformed = self.client.post("/api/evaluation/jobs", json={"filename":"test.png","size":50})
        self.assertEqual(malformed.status_code, 422)
        malformed_csv = self.client.post("/api/evaluation/jobs", json={
            "filename":"test.avi","size":50,"annotations":"start_sec,end_sec,label\n1,0,normal",
        })
        self.assertEqual(malformed_csv.status_code, 422)
        pending = self.client.post("/api/evaluation/jobs", json={"filename":"test.avi","size":50}).json()
        self.assertEqual(self.client.delete(f"/api/evaluation/jobs/{pending['id']}").json()["state"], "cancelled")
        invalid = self.client.post("/api/evaluation/jobs", json={"filename":"invalid.avi","size":12}).json()
        self.assertEqual(self.client.put(f"/api/evaluation/jobs/{invalid['id']}/video",content=b"short").status_code, 422)

        path = self.root / "test.avi"
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 10, (96, 64))
        self.assertTrue(writer.isOpened())
        try:
            for _ in range(12):
                writer.write(np.zeros((64, 96, 3), dtype=np.uint8))
        finally:
            writer.release()
        binary = path.read_bytes()
        queued = self.client.post("/api/evaluation/jobs", json={"filename":"test.avi","size":len(binary),
            "condition":"Synthetic blank frames","annotations":"start_sec,end_sec,label\n0,1,normal\n"}).json()
        job_url = f"/api/evaluation/jobs/{queued['id']}"
        self.assertEqual(self.client.put(job_url+"/video",content=binary).status_code, 202)
        until = time.monotonic() + 25
        while time.monotonic() < until:
            job = self.client.get(job_url).json()
            if job["state"] in {"completed","failed"}:
                break
            time.sleep(.15)
        self.assertEqual(job["state"], "completed", job)
        report = job["report"]
        self.assertEqual(report["frames"], 12)
        self.assertGreater(report["processing_fps"], 0)
        self.assertEqual(report["metrics"]["status"], "not_evaluated")
        self.assertTrue(all(sample["state"] == "UNAVAILABLE" for sample in report["samples"]))
        self.assertFalse((self.root / "unused.db").exists())
