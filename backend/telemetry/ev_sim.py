import time
import math
import random
from typing import Dict, Any


class EVTelemetrySimulator:
    def __init__(self):
        self.speed_kph: float = 75.0
        self.cruise_target_kph: float = 75.0
        self.battery_pct: float = 84.5
        self.gear: str = "D"
        self.drive_mode: str = "COMFORT"
        self.power_kw: float = 22.0
        self.hazard_lights: bool = False
        self.autonomous_braking: bool = False
        self.safety_intervention: str = "NORMAL"

        self.last_update_time: float = time.time()
        self.hazard_blink_state: bool = False
        self.hazard_timer: float = 0.0

    def update(self, driver_state: str, delta_sec: float = 0.05) -> Dict[str, Any]:
        """
        Update EV powertrain and safety dynamics based on current driver state.
        delta_sec: elapsed time since last tick
        """
        now = time.time()
        dt = delta_sec

        # Drain battery slightly while driving
        if self.speed_kph > 1.0:
            self.battery_pct = max(5.0, self.battery_pct - (0.003 * dt))

        # Range estimate based on battery (~4.2 km per %)
        estimated_range_km = self.battery_pct * 4.2

        # React to driver state
        if driver_state == "CRITICAL":
            # Autonomous safety intervention: emergency deceleration & hazard lights
            self.autonomous_braking = True
            self.hazard_lights = True
            self.safety_intervention = "EMERGENCY_AUTONOMOUS_SLOWDOWN"

            # Decelerate rapidly and safely: ~6.5 km/h per second
            self.speed_kph = max(0.0, self.speed_kph - (6.5 * dt))
            # Heavy regenerative braking
            self.power_kw = -42.0 if self.speed_kph > 0.0 else 0.0

        elif driver_state in ["DROWSY", "DISTRACTED"]:
            self.autonomous_braking = False
            self.hazard_lights = False
            self.safety_intervention = "ATTENTION_ALERT"

            # Mild hesitation: dip speed slightly
            target = self.cruise_target_kph - 8.0
            if self.speed_kph > target:
                self.speed_kph = max(target, self.speed_kph - (2.0 * dt))
            self.power_kw = 8.0

        else:  # NORMAL
            self.autonomous_braking = False
            self.hazard_lights = False
            self.safety_intervention = "NORMAL"

            # Smooth cruise acceleration / hover around target with tiny realistic road noise
            road_noise = math.sin(now * 1.5) * 0.8
            if self.speed_kph < self.cruise_target_kph:
                self.speed_kph = min(self.cruise_target_kph, self.speed_kph + (4.0 * dt))
            else:
                self.speed_kph = self.cruise_target_kph + road_noise

            self.power_kw = 18.0 + (road_noise * 3.0)

        # Hazard light blinking timer (toggle at ~1.5 Hz)
        if self.hazard_lights:
            self.hazard_timer += dt
            if self.hazard_timer >= 0.35:
                self.hazard_timer = 0.0
                self.hazard_blink_state = not self.hazard_blink_state
        else:
            self.hazard_blink_state = False
            self.hazard_timer = 0.0

        return {
            "speed_kph": round(self.speed_kph, 1),
            "target_speed_kph": round(self.cruise_target_kph, 1),
            "battery_pct": round(self.battery_pct, 2),
            "range_km": round(estimated_range_km, 1),
            "gear": self.gear,
            "drive_mode": self.drive_mode,
            "power_kw": round(self.power_kw, 1),
            "hazard_lights": self.hazard_lights,
            "hazard_blink_state": self.hazard_blink_state,
            "autonomous_braking": self.autonomous_braking,
            "safety_intervention": self.safety_intervention,
        }

    def reset_intervention(self):
        """Driver manually resets / takes over after safety slowdown."""
        self.autonomous_braking = False
        self.hazard_lights = False
        self.safety_intervention = "NORMAL"
        self.speed_kph = min(self.speed_kph, 30.0)  # Start from safe speed
