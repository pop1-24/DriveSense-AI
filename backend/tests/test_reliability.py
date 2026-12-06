import unittest
from unittest.mock import Mock, patch

import numpy as np

from backend.vision.detector import PhoneDetector

from backend.vision.state_machine import DriverStateMachine


class TestObservationContinuity(unittest.TestCase):
    def sample(self, stamp, machine, ear=.31, mar=.2, yaw=0, phone=False):
        return machine.process(ear, mar, 0, yaw, 0, phone, now=stamp)

    def test_gap_and_missing_eye_do_not_count_as_closure(self):
        machine = DriverStateMachine()
        self.sample(0, machine, ear=.1)
        self.assertEqual(self.sample(2, machine, ear=.1)["eye_closed_duration"], 0)
        missing = self.sample(2.2, machine, ear=None)
        self.assertEqual(missing["state"], "UNAVAILABLE")
        self.assertIsNone(missing["perclos_pct"])
        self.assertEqual(self.sample(2.4, machine, ear=.1)["eye_closed_duration"], 0)
        self.assertFalse(machine.pop_completed_events())

    def test_perclos_requires_observed_time(self):
        machine = DriverStateMachine()
        for frame in range(14 * 10):
            self.assertIsNone(self.sample(frame / 10, machine)["perclos_pct"])
        for frame in range(140, 171):
            packet = self.sample(frame / 10, machine)
        self.assertEqual(packet["perclos_pct"], 0)
        self.assertEqual(packet["perclos_valid_seconds"], 17)
        packet = self.sample(48, machine)
        self.assertIsNone(packet["perclos_pct"])
        self.assertEqual(packet["perclos_valid_seconds"], 17)

    def test_calibration_changes_eye_limit_and_pose_reference(self):
        machine = DriverStateMachine({"neutral_ear": .24, "neutral_yaw": 10})
        packet = self.sample(0, machine, ear=.2, yaw=10)
        self.assertAlmostEqual(packet["effective_ear_threshold"], .18)
        self.assertEqual(packet["yaw"], 0)
        self.assertEqual(packet["state"], "NORMAL")
        machine.update_config({"neutral_ear": None, "neutral_yaw": None})
        self.assertEqual(self.sample(.1, machine, yaw=10)["yaw"], 10)

    def test_combined_cues_escalate_and_yawn_deduplicates(self):
        machine = DriverStateMachine({"ear_critical_time_sec": 8})
        for frame in range(34):
            packet = self.sample(frame / 10, machine, ear=.1, phone=True)
        self.assertEqual(packet["state"], "CRITICAL")
        self.assertEqual(set(packet["risk_cues"]), {"eye_closure", "phone_presence"})
        machine = DriverStateMachine()
        for frame in range(60):
            packet = self.sample(frame / 10, machine, mar=.85)
        self.assertEqual(packet["yawn_count"], 1)
        machine.interrupt(6)
        self.assertEqual([event.event_type for event in machine.pop_completed_events()], ["DROWSY_YAWN"])

class TestPhoneFreshness(unittest.TestCase):
    def test_old_empty_result_is_not_a_current_clear_observation(self):
        model = Mock(return_value=[])
        with patch("backend.vision.detector.YOLO", return_value=model):
            detector = PhoneDetector(detect_interval=4)
            image = np.zeros((40, 40, 3), dtype=np.uint8)
            detector.detect(image, 10)
            self.assertTrue(detector.last_inference_ok)
            detector.detect(image, 10.7)
            self.assertFalse(detector.last_inference_ok)
            self.assertEqual(model.call_count, 1)
