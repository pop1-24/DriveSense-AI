import os
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import Mock, patch

import cv2
import numpy as np

from backend.db.database import get_session_summary, init_db
from backend.streamer import VisionStreamer
from backend.vision.detector import PhoneDetector
from backend.vision.face_mesh import FaceMeshResult


class TestMonitoring(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, {
            "DRIVESENSE_DB_PATH": str(Path(temp) / "sessions.db"),
            "DRIVESENSE_SYNTHETIC": "0",
        }))
        self.face = self.enterContext(patch("backend.streamer.FaceMeshDetector")).return_value
        self.phone = self.enterContext(patch("backend.streamer.PhoneDetector")).return_value
        self.phone.detect.return_value = []
        self.phone.last_inference_ok = True
        init_db()
        self.worker = VisionStreamer()
        self.addCleanup(self.worker.stop)
        self.frame = np.zeros((48, 64, 3), dtype=np.uint8)
        self.face.draw_overlays.side_effect = lambda frame, *args, **kwargs: frame

    def sample(self, source="webcam", now=None):
        self.worker._process_frame(self.frame, source, now or time.monotonic(), 0.05)
        return self.worker.get_latest_telemetry()

    def valid_face(self, ear=0.3):
        self.face.process.return_value = FaceMeshResult(
            face_detected=True, ear=ear, mar=0.2,
            rvec=np.zeros(3), tvec=np.ones(3),
        )

    def test_unavailable_sources_and_failed_detections(self):
        self.assertEqual(self.sample("camera_unavailable")["driver_state"], "UNAVAILABLE")
        self.face.process.return_value = FaceMeshResult(face_detected=False)
        self.assertEqual(self.sample()["monitoring_status"], "face_missing")
        self.face.process.return_value = FaceMeshResult(face_detected=True)
        self.assertEqual(self.sample()["monitoring_status"], "pose_unavailable")

        self.face.process.side_effect = RuntimeError("test detector exception")
        with self.assertLogs("backend.streamer", level="ERROR"):
            self.assertEqual(self.sample()["monitoring_status"], "detection_failed")
        self.face.process.side_effect = None

        self.valid_face()
        self.phone.last_inference_ok = False
        self.assertEqual(self.sample()["driver_state"], "UNAVAILABLE")
        self.phone.last_inference_ok = True
        self.assertEqual(self.sample()["driver_state"], "NORMAL")
        self.worker.latest_frame_time -= 4
        stale = self.worker.get_latest_telemetry()
        self.assertEqual(stale["monitoring_status"], "stale")
        self.assertEqual(stale["driver_state"], "UNAVAILABLE")
        self.assertIsNone(stale["ear"])
        self.assertNotIn("state", stale)
        self.assertIsNone(stale["raw_ear"])
        self.assertIsNone(stale["raw_signals"])

    def test_working_camera_is_released_on_stop(self):
        self.valid_face()
        camera = Mock()
        first_frame = Event()

        def read():
            first_frame.set()
            return True, self.frame

        camera.read.side_effect = read
        with patch("backend.streamer.cv2.VideoCapture", return_value=camera):
            self.worker.start()
            try:
                self.assertTrue(first_frame.wait(2))
            finally:
                self.worker.stop()
        camera.release.assert_called_once()
        self.face.close.assert_called_once()

    def test_end_session_finalizes_active_alert_once(self):
        self.valid_face(ear=0.1)
        self.worker.ev_sim.speed_kph = 15  # Keep the simulated high-speed upgrade out of this fixture.
        start = time.monotonic() - 2.6
        for offset in (0, .4, .8, 1.2, 1.6, 2.1):
            self.sample(now=start + offset)
        session_id = self.worker.current_session_id
        self.assertEqual(self.worker.latest_telemetry["driver_state"], "DROWSY")

        summary = self.worker.end_current_session()
        self.assertEqual(summary["total_drowsy_events"], 1)
        self.assertEqual(self.worker.end_current_session(), summary)
        self.sample()
        self.assertEqual(len(get_session_summary(session_id)["events"]), 1)
        self.assertNotEqual(self.worker.start_new_session()["id"], session_id)

    def test_busy_vision_discards_older_camera_inputs(self):
        camera = Mock()
        processing = Event()
        burst = Event()
        resume = Event()
        processed_latest = Event()
        original = self.worker._process_frame
        frames = 0

        def read():
            nonlocal frames
            frames += 1
            if frames == 2:
                processing.wait(2)
            if frames == 31:
                burst.set()
                processed_latest.wait(2)
                return False, None
            return True, self.frame.copy()

        def process(*args):
            if not processing.is_set():
                processing.set()
                resume.wait(2)
            original(*args)
            if self.worker.dropped_frames:
                processed_latest.set()

        self.valid_face()
        camera.read.side_effect = read
        with patch("backend.streamer.cv2.VideoCapture", return_value=camera), patch.object(
            self.worker, "_process_frame", side_effect=process
        ):
            self.worker.start()
            try:
                self.assertTrue(burst.wait(2))
                resume.set()
                self.assertTrue(processed_latest.wait(2))
                self.assertGreaterEqual(self.worker.dropped_frames, 28)
                self.assertEqual(self.worker.latest_telemetry["performance"]["input_buffer_capacity"], 1)
            finally:
                resume.set()
                processed_latest.set()
                self.worker.stop()
        camera.release.assert_called_once()

    def test_unavailable_camera_is_released_and_falls_back(self):
        camera = Mock()
        camera.isOpened.return_value = False
        preview = Event()
        process_frame = self.worker._process_frame

        def process(*args):
            process_frame(*args)
            preview.set()

        with patch("backend.streamer.cv2.VideoCapture", return_value=camera), patch.object(
            self.worker, "_process_frame", side_effect=process
        ):
            self.worker.start()
            try:
                self.assertTrue(preview.wait(2))
                self.assertEqual(self.worker.get_latest_telemetry()["monitoring_status"], "camera_unavailable")
                self.assertEqual(self.worker.get_latest_telemetry()["driver_state"], "UNAVAILABLE")
            finally:
                self.worker.stop()
        camera.release.assert_called_once()
        camera.read.assert_not_called()

    def test_failed_finalization_can_retry_without_duplicate_event(self):
        self.valid_face(ear=0.1)
        self.worker.ev_sim.speed_kph = 15  # Keep the simulated high-speed upgrade out of this fixture.
        start = time.monotonic() - 2.6
        for offset in (0, .4, .8, 1.2, 1.6, 2.1):
            self.sample(now=start + offset)
        session_id = self.worker.current_session_id

        with patch("backend.db.database._finalize_session", side_effect=sqlite3.OperationalError):
            with self.assertRaises(sqlite3.OperationalError):
                self.worker.end_current_session()
        self.assertEqual(get_session_summary(session_id)["events"], [])
        self.assertEqual(self.worker.end_current_session()["total_drowsy_events"], 1)
        self.assertEqual(len(get_session_summary(session_id)["events"]), 1)


    def test_live_confidence_cues_thresholds_and_distinct_frames(self):
        self.valid_face(ear=0.1)
        self.worker.show_yolo = False
        self.phone.detect.return_value = [{"confidence": 0.88}]
        start = time.monotonic() - 2.2
        first = self.sample(now=start)
        for offset in (.4, .8, 1.2, 1.6):
            latest = self.sample(now=start + offset)
        self.assertEqual(latest["driver_state"], "DROWSY")
        self.assertEqual(set(latest["risk_cues"]), {"eye_closure", "phone_presence"})
        self.assertEqual(latest["active_alert"]["event_type"], "DROWSY_EYES")
        self.assertEqual(latest["phone_confidence"], 0.88)
        self.assertEqual(latest["thresholds"]["ear_threshold"], self.worker.state_machine.config["ear_threshold"])
        self.assertEqual(latest["frame_sequence"], first["frame_sequence"] + 4)
        self.assertGreater(latest["performance"]["jpeg_fps"], 0)
        self.assertGreaterEqual(latest["performance"]["processing_ms"], 0)
        synthetic = self.sample("synthetic")
        self.assertEqual(synthetic["driver_state"], "UNAVAILABLE")
        self.assertIsNone(synthetic["phone_confidence"])
        self.assertIsNone(synthetic["performance"]["capture_fps"])
        self.assertEqual(synthetic["risk_cues"], [])


    def test_phone_overlay_does_not_control_inference(self):
        self.valid_face()
        self.worker.show_yolo = False
        self.phone.detect.return_value = [{"confidence": 0.9}]
        self.assertTrue(self.sample()["phone_detected"])
        self.phone.draw_detections.assert_not_called()


class TestPhoneDetector(unittest.TestCase):
    def test_inference_cadence_and_cache_after_error(self):
        with patch("backend.vision.detector.YOLO") as load:
            model = load.return_value
            model.side_effect = [[], RuntimeError("test inference exception")]
            detector = PhoneDetector(detect_interval=3)
            frame = np.zeros((48, 64, 3), dtype=np.uint8)
            for _ in range(3):
                self.assertEqual(detector.detect(frame), [])
            self.assertEqual(model.call_count, 1)
            self.assertTrue(detector.last_inference_ok)
            self.assertEqual(detector.detect(frame), [])
            self.assertFalse(detector.last_inference_ok)


    def test_phone_box_fields_and_class_filter(self):
        import torch

        box = Mock()
        box.xyxy = torch.tensor([[4, 8, 20, 30]])
        box.conf = torch.tensor([0.9])
        box.cls = torch.tensor([67])
        result = Mock(boxes=[box])

        with patch("backend.vision.detector.YOLO", return_value=Mock(return_value=[result])) as load:
            detector = PhoneDetector()
            frame = np.zeros((48, 64, 3), dtype=np.uint8)
            detection, = detector.detect(frame)
            self.assertEqual(detection["box"], [4, 8, 20, 30])
            self.assertEqual(detection["label"], "cell phone")
            self.assertAlmostEqual(detection["confidence"], 0.9)
            self.assertEqual(load.return_value.call_args.kwargs["classes"], [67])


class TestRiskCues(unittest.TestCase):
    def test_yawn_head_turn_and_phone_need_sustained_evidence(self):
        from backend.vision.state_machine import DriverStateMachine

        for overrides, duration, state, cause in (
            ({"raw_mar": 0.8}, 1.9, "DROWSY", "DROWSY_YAWN"),
            ({"yaw": 25.0}, 2.1, "DISTRACTED", "DISTRACTED_HEAD_POSE"),
            ({"phone_detected": True}, 1.3, "DISTRACTED", "DISTRACTED_PHONE"),
        ):
            with self.subTest(cause=cause):
                machine = DriverStateMachine()
                inputs = {
                    "raw_ear": 0.3, "raw_mar": 0.2, "pitch": 0,
                    "yaw": 0, "roll": 0, "phone_detected": False,
                    **overrides,
                }
                self.assertEqual(machine.process(**inputs, now=100)["state"], "NORMAL")
                for step in range(1, int(duration * 10) + 1):
                    result = machine.process(**inputs, now=100 + step / 10)
                self.assertEqual(result["state"], state)
                self.assertEqual(machine.active_event_type, cause)



class TestHeadPose(unittest.TestCase):
    def test_frontal_reference_and_yaw(self):
        from backend.vision.constants import MODEL_POINTS_3D, POSE_LANDMARK_INDICES
        from backend.vision.metrics import estimate_head_pose, get_camera_matrix

        self.assertEqual(POSE_LANDMARK_INDICES, [1, 152, 33, 263, 61, 291])
        camera, distortion = get_camera_matrix(640, 480)
        frontal = np.diag([1.0, -1.0, -1.0])
        for angle in (0, -25, 25):
            with self.subTest(angle=angle):
                yaw_rotation, _ = cv2.Rodrigues(np.array([0.0, np.radians(angle), 0.0]))
                rvec, _ = cv2.Rodrigues(yaw_rotation @ frontal)
                pixels, _ = cv2.projectPoints(
                    MODEL_POINTS_3D, rvec, np.array([0.0, 0.0, 1400.0]), camera, distortion,
                )
                ok, pitch, yaw, roll, _, _ = estimate_head_pose(pixels.reshape(-1, 2), 640, 480)
                self.assertTrue(ok)
                self.assertAlmostEqual(pitch, 0, places=3)
                self.assertAlmostEqual(yaw, angle, places=3)
                self.assertAlmostEqual(roll, 0, places=3)
