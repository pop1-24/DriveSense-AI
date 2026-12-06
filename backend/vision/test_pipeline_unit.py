import unittest
import numpy as np
from backend.vision.metrics import calculate_ear, calculate_mar, estimate_head_pose
from backend.vision.state_machine import DriverStateMachine, STATE_NORMAL, STATE_DROWSY, STATE_DISTRACTED, STATE_CRITICAL


class TestVisionMetrics(unittest.TestCase):
    def test_ear_open_eyes(self):
        # Coordinates approximating an open eye
        # [p1 (inner), p2 (top outer), p3 (top inner), p4 (outer), p5 (bottom inner), p6 (bottom outer)]
        p1 = np.array([10.0, 50.0])
        p2 = np.array([20.0, 40.0])
        p3 = np.array([30.0, 40.0])
        p4 = np.array([40.0, 50.0])
        p5 = np.array([30.0, 60.0])
        p6 = np.array([20.0, 60.0])
        ear = calculate_ear([p1, p2, p3, p4, p5, p6])
        self.assertGreater(ear, 0.30)

    def test_ear_closed_eyes(self):
        # Eyelids almost touching
        p1 = np.array([10.0, 50.0])
        p2 = np.array([20.0, 49.0])
        p3 = np.array([30.0, 49.0])
        p4 = np.array([40.0, 50.0])
        p5 = np.array([30.0, 51.0])
        p6 = np.array([20.0, 51.0])
        ear = calculate_ear([p1, p2, p3, p4, p5, p6])
        self.assertLess(ear, 0.15)

    def test_mar_calculation(self):
        mouth_dict = {
            "corner_left": np.array([20.0, 50.0]),
            "corner_right": np.array([80.0, 50.0]),
            "top": np.array([50.0, 20.0]),
            "bottom": np.array([50.0, 80.0]),
            "upper_left": np.array([35.0, 30.0]),
            "lower_left": np.array([35.0, 70.0]),
            "upper_right": np.array([65.0, 30.0]),
            "lower_right": np.array([65.0, 70.0]),
        }
        mar = calculate_mar(mouth_dict)
        self.assertGreater(mar, 0.70)

    def test_state_machine_drowsiness_and_escalation(self):
        sm = DriverStateMachine({
            "ear_threshold": 0.22,
            "ear_time_threshold_sec": 1.0,
            "ear_critical_time_sec": 2.5,
            "ear_history_size": 3,
        })

        t = 1000.0
        dt = 0.05  # 20 FPS simulation

        # 1. Normal state for 1 second
        for _ in range(20):
            t += dt
            res = sm.process(raw_ear=0.35, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_NORMAL)

        # 2. Blink for 0.3s (6 frames) -> should remain NORMAL due to hysteresis
        for _ in range(6):
            t += dt
            res = sm.process(raw_ear=0.10, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_NORMAL)

        # 3. Eyes stay closed for another 1.2s (total > 1.0s continuous closed) -> transitions to DROWSY
        for _ in range(24):
            t += dt
            res = sm.process(raw_ear=0.10, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_DROWSY)

        # 4. Eyes stay closed for another 2.0s (total > 2.5s closed) -> escalates to CRITICAL
        for _ in range(40):
            t += dt
            res = sm.process(raw_ear=0.10, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_CRITICAL)

        # 5. Eyes open: 0.2s -> recovery hysteresis keeps it CRITICAL
        for _ in range(4):
            t += dt
            res = sm.process(raw_ear=0.35, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_CRITICAL)

        # 6. Eyes open sustained for > 0.8s -> recovers to NORMAL
        for _ in range(20):
            t += dt
            res = sm.process(raw_ear=0.35, raw_mar=0.20, pitch=0.0, yaw=0.0, roll=0.0, phone_detected=False, now=t)
        self.assertEqual(res["state"], STATE_NORMAL)

        # 7. Check logged events
        events = sm.pop_completed_events()
        self.assertGreaterEqual(len(events), 2)
        event_types = [e.event_type for e in events]
        self.assertTrue(any("CRITICAL" in et for et in event_types))
        self.assertTrue(any("DROWSY" in et for et in event_types))


if __name__ == "__main__":
    unittest.main()
