import math
import time
from collections import deque
from dataclasses import dataclass
from typing import Any

from backend.vision.constants import DEFAULT_CONFIG, STATE_NORMAL, STATE_DROWSY, STATE_DISTRACTED, STATE_CRITICAL

MAX_OBSERVATION_GAP = 0.75
PERCLOS_WINDOW = 60.0
PERCLOS_MIN_VALID_SECONDS = 15.0
YAWN_COOLDOWN = 3.0
RECOVERY_SECONDS = 0.6
COMBINED_CRITICAL_SECONDS = 1.5
NOT_AVAILABLE = "Driver observations unavailable"

CUES = ("eye_closure", "mouth_opening", "head_deviation", "phone_presence")
EVENT_CUE = {
    "DROWSY_EYES": "eye_closure", "CRITICAL_DROWSY": "eye_closure",
    "CRITICAL_HIGH_SPEED_DROWSY": "eye_closure", "DROWSY_YAWN": "mouth_opening",
    "DISTRACTED_HEAD_POSE": "head_deviation", "CRITICAL_DISTRACTED": "head_deviation",
    "DISTRACTED_PHONE": "phone_presence",
}


@dataclass
class CompletedEvent:
    event_type: str
    start_time: float
    end_time: float
    duration_sec: float
    peak_metric_value: float
    description: str
    vehicle_speed_at_start: float = 0.0


class DriverStateMachine:
    def __init__(self, config: dict[str, Any] | None = None):
        self.config = {**DEFAULT_CONFIG, **(config or {})}
        self.completed_events: list[CompletedEvent] = []
        self.eye_observations: deque[tuple[float, float, bool]] = deque(maxlen=10000)
        self.first_sample: float | None = None
        self.last_yawn: float | None = None
        self.yawn_count = 0
        self._clear_tracking()

    def _clear_tracking(self):
        self.current_state = "UNAVAILABLE"
        self.alert_message = NOT_AVAILABLE
        self.last_sample: float | None = None
        self.previous_eye_closed: bool | None = None
        self.smoothed: dict[str, float | None] = {key: None for key in ("ear", "mar", "pitch", "yaw", "roll")}
        self.since: dict[str, float | None] = dict.fromkeys(CUES)
        self.recovery_start_time: float | None = None
        self.combined_since: float | None = None
        self.active_event_type: str | None = None
        self.active_event_start: float | None = None
        self.active_peak_metric = 0.0
        self.active_event_speed = 0.0
        self.yawn_episode = False
        self.yawn_logged = False

    def update_config(self, new_config: dict[str, Any]):
        # Calibrated offsets and thresholds must never retroactively extend an event.
        keys = {"ear_threshold", "mar_threshold", "yaw_threshold_deg", "pitch_up_threshold_deg",
                "pitch_down_threshold_deg", "phone_conf_threshold", "phone_time_threshold_sec",
                "ear_time_threshold_sec", "ear_critical_time_sec", "pose_time_threshold_sec",
                "mar_time_threshold_sec", "distraction_critical_sec", "neutral_yaw", "neutral_pitch",
                "neutral_roll", "neutral_ear"}
        if self.last_sample is not None and any(
            self.config.get(key) != value for key, value in new_config.items() if key in keys
        ):
            self.interrupt(self.last_sample)
            self.eye_observations.clear()
            self.first_sample = None
        self.config.update(new_config)

    def effective_ear_threshold(self):
        threshold = self.config["ear_threshold"]
        baseline = self.config.get("neutral_ear")
        return min(threshold, baseline * .75) if baseline else threshold

    def _filter(self, key: str, value: float | None, delta: float, tau: float):
        if value is None or not math.isfinite(value):
            self.smoothed[key] = None
            return None
        prior = self.smoothed[key]
        self.smoothed[key] = value if prior is None else prior + (1 - math.exp(-delta / tau)) * (value - prior)
        return self.smoothed[key]

    def _duration(self, key: str, active: bool, now: float):
        if not active:
            self.since[key] = None
            return 0.0
        if self.since[key] is None:
            self.since[key] = now
        return now - self.since[key]

    def _perclos(self, now: float, prior_time: float | None, eyes_closed: bool | None):
        if eyes_closed is not None and self.previous_eye_closed is not None and prior_time is not None:
            self.eye_observations.append((prior_time, now, self.previous_eye_closed))
        cutoff = now - PERCLOS_WINDOW
        while self.eye_observations and self.eye_observations[0][1] <= cutoff:
            self.eye_observations.popleft()
        valid = closed = 0.0
        for start, end, was_closed in self.eye_observations:
            duration = end - max(cutoff, start)
            valid += duration
            if was_closed:
                closed += duration
        observed_window = min(PERCLOS_WINDOW, now - self.first_sample) if self.first_sample is not None else 0.0
        score = round(100 * closed / valid, 1) if valid >= PERCLOS_MIN_VALID_SECONDS and valid >= .7 * observed_window else None
        return score, round(valid, 1)

    def process(
        self, raw_ear: float | None, raw_mar: float | None, pitch: float | None, yaw: float | None,
        roll: float | None, phone_detected: bool | None, vehicle_speed: float = 0.0, now: float | None = None,
    ) -> dict[str, Any]:
        now = time.monotonic() if now is None else now
        previous = self.last_sample
        if previous is not None and (now < previous or now - previous > MAX_OBSERVATION_GAP):
            self.interrupt(previous)
            if now < previous:
                self.first_sample = None
                self.last_yawn = None
                self.eye_observations.clear()
            previous = None
        delta = now - previous if previous is not None else 0.0
        self.last_sample = now
        if self.first_sample is None:
            self.first_sample = now

        ear = self._filter("ear", raw_ear, delta, .10)
        mar = self._filter("mar", raw_mar, delta, .18)
        pitch = self._filter("pitch", pitch - (self.config.get("neutral_pitch") or 0) if pitch is not None else None, delta, .16)
        yaw = self._filter("yaw", yaw - (self.config.get("neutral_yaw") or 0) if yaw is not None else None, delta, .16)
        roll = self._filter("roll", roll - (self.config.get("neutral_roll") or 0) if roll is not None else None, delta, .16)
        ear_threshold = self.effective_ear_threshold()
        eye_closed = None if ear is None else ear < ear_threshold + (.025 if self.previous_eye_closed else 0)
        perclos, valid_seconds = self._perclos(now, previous, eye_closed)
        self.previous_eye_closed = eye_closed

        mouth_open = mar is not None and mar > self.config["mar_threshold"] - (.05 if self.since["mouth_opening"] is not None else 0)
        pose_valid = pitch is not None and yaw is not None
        margin = 4 if self.since["head_deviation"] is not None else 0
        off_road = pose_valid and (
            abs(yaw) > self.config["yaw_threshold_deg"] - margin
            or pitch > self.config["pitch_down_threshold_deg"] - margin
            or pitch < self.config["pitch_up_threshold_deg"] + margin
        )

        eyes = self._duration("eye_closure", eye_closed is True, now)
        mouth = self._duration("mouth_opening", mouth_open, now)
        head = self._duration("head_deviation", off_road, now)
        phone = self._duration("phone_presence", phone_detected is True, now)
        cue_validity = {"eye_closure": ear is not None, "mouth_opening": mar is not None,
                        "head_deviation": pose_valid, "phone_presence": phone_detected is not None}

        eye_warning = eyes >= self.config["ear_time_threshold_sec"]
        mouth_warning = mouth >= self.config["mar_time_threshold_sec"]
        head_warning = head >= self.config["pose_time_threshold_sec"]
        phone_warning = phone >= self.config["phone_time_threshold_sec"]
        if not mouth_open:
            self.yawn_episode = self.yawn_logged = False
        if mouth_warning and not self.yawn_episode and (self.last_yawn is None or now - self.last_yawn >= YAWN_COOLDOWN):
            self.yawn_count += 1
            self.last_yawn = now
            self.yawn_episode = True

        cues = [cue for cue, confirmed in zip(CUES, (eye_warning, mouth_warning, head_warning, phone_warning)) if confirmed]
        combined = sum((eye_warning, head_warning, phone_warning)) >= 2
        if combined:
            if self.combined_since is None:
                self.combined_since = now
        else:
            self.combined_since = None

        proposed, cause, message, peak = self._classify(
            now, vehicle_speed, ear, mar, pitch, yaw, eyes, head, phone,
            eye_warning, mouth_warning, head_warning, phone_warning, cue_validity,
        )
        current_cue = EVENT_CUE.get(self.active_event_type)
        lost_signal = current_cue is not None and not cue_validity[current_cue]
        if self.active_event_type == "CRITICAL_COMBINED":
            lost_signal = sum(cue_validity[cue] for cue in ("eye_closure", "head_deviation", "phone_presence")) < 2
        if self.active_event_type and (lost_signal or proposed == "UNAVAILABLE"):
            self._close_active_event(previous if previous is not None else now)

        # Keep a short recovery hold only when the relevant observations are still valid.
        rank = {"UNAVAILABLE": -1, "NORMAL": 0, "DROWSY": 1, "DISTRACTED": 1, "CRITICAL": 2}
        hold = (not lost_signal and self.active_event_type is not None and proposed != "UNAVAILABLE"
                and rank[proposed] < rank[self.current_state])
        if hold and self.recovery_start_time is None:
            self.recovery_start_time = now
        if not hold or now - self.recovery_start_time >= RECOVERY_SECONDS:
            self.recovery_start_time = None
            if cause != self.active_event_type:
                self._close_active_event(now)
                if cause:
                    self.active_event_type, self.active_event_start = cause, now
                    self.active_peak_metric = peak
                    self.active_event_speed = vehicle_speed
                    self.active_event_desc = message
                    if cause == "DROWSY_YAWN":
                        self.yawn_logged = True
            elif cause:
                if cause in {"DROWSY_EYES", "CRITICAL_DROWSY", "CRITICAL_HIGH_SPEED_DROWSY"}:
                    self.active_peak_metric = min(self.active_peak_metric, peak)
                else:
                    self.active_peak_metric = max(self.active_peak_metric, peak)
            self.current_state, self.alert_message = proposed, message

        return {
            "state": self.current_state, "alert_message": self.alert_message,
            "ear": ear, "mar": mar, "raw_ear": raw_ear, "raw_mar": raw_mar,
            "pitch": pitch, "yaw": yaw, "roll": roll,
            "eye_closed_duration": eyes, "mouth_open_duration": mouth,
            "distraction_duration": head, "phone_visible_duration": phone,
            "phone_detected": phone_detected, "risk_cues": cues,
            "signal_validity": cue_validity, "perclos_pct": perclos if ear is not None else None,
            "perclos_valid_seconds": valid_seconds, "yawn_count": self.yawn_count,
            "effective_ear_threshold": ear_threshold,
        }

    def _classify(self, now, speed, ear, mar, pitch, yaw, eyes, head, phone,
                  eye_warning, mouth_warning, head_warning, phone_warning, validity):
        if eyes >= self.config["ear_critical_time_sec"]:
            return "CRITICAL", "CRITICAL_DROWSY", f"Sustained eye closure ({eyes:.1f} s)", ear
        if head >= self.config["distraction_critical_sec"]:
            return "CRITICAL", "CRITICAL_DISTRACTED", f"Sustained head deviation ({head:.1f} s)", max(abs(yaw), abs(pitch))
        if eyes >= 2.0 and speed > 60:
            return "CRITICAL", "CRITICAL_HIGH_SPEED_DROWSY", f"Eye closure at simulated {speed:.0f} km/h", ear
        if self.combined_since is not None and now - self.combined_since >= COMBINED_CRITICAL_SECONDS:
            return "CRITICAL", "CRITICAL_COMBINED", "Multiple sustained driver-monitoring cues", now - self.combined_since
        if eye_warning:
            return "DROWSY", "DROWSY_EYES", f"Prolonged eye closure ({eyes:.1f} s)", ear
        if head_warning:
            direction = ("Down" if pitch > self.config["pitch_down_threshold_deg"] else "Up"
                         if pitch < self.config["pitch_up_threshold_deg"] else "Left" if yaw > 0 else "Right")
            return "DISTRACTED", "DISTRACTED_HEAD_POSE", f"Head orientation: {direction} ({head:.1f} s)", max(abs(yaw), abs(pitch))
        if phone_warning:
            return "DISTRACTED", "DISTRACTED_PHONE", f"Sustained phone presence ({phone:.1f} s)", 1.0
        if mouth_warning and self.yawn_episode and (not self.yawn_logged or self.active_event_type == "DROWSY_YAWN"):
            return "DROWSY", "DROWSY_YAWN", f"Sustained mouth opening (MAR {mar:.2f})", mar
        if not all(validity.values()):
            return "UNAVAILABLE", None, NOT_AVAILABLE, 0.0
        return "NORMAL", None, "No active alert in the monitored signals", 0.0

    def _close_active_event(self, end_time: float):
        if self.active_event_type and self.active_event_start is not None:
            duration = end_time - self.active_event_start
            if duration >= 0.5:
                self.completed_events.append(CompletedEvent(
                    event_type=self.active_event_type, start_time=self.active_event_start,
                    end_time=end_time, duration_sec=duration, peak_metric_value=self.active_peak_metric,
                    description=self.active_event_desc, vehicle_speed_at_start=self.active_event_speed,
                ))
        self.active_event_type = None
        self.active_event_start = None

    def interrupt(self, now: float):
        """End active evidence and prevent unobserved time from entering PERCLOS."""
        self._close_active_event(min(now, self.last_sample) if self.last_sample is not None else now)
        self._clear_tracking()

    def pop_completed_events(self) -> list[CompletedEvent]:
        events, self.completed_events = self.completed_events, []
        return events
