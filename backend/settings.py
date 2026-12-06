"""Validated monitoring configuration with atomic persistence outside SQLite."""
import logging
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from backend.db.database import DB_FILE
from backend.vision.constants import DEFAULT_CONFIG

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/settings", tags=["settings"])
Ratio = Annotated[float, Field(gt=0, le=2)]
Seconds = Annotated[float, Field(ge=.1, le=60)]
Angle = Annotated[float, Field(ge=1, le=85)]
Confidence = Annotated[float, Field(ge=.05, le=.99)]


class ConfigUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    ear_threshold: Ratio | None = None
    ear_time_threshold_sec: Seconds | None = None
    ear_critical_time_sec: Seconds | None = None
    mar_threshold: Ratio | None = None
    mar_time_threshold_sec: Seconds | None = None
    yaw_threshold_deg: Angle | None = None
    pitch_down_threshold_deg: Angle | None = None
    pitch_up_threshold_deg: Annotated[float, Field(ge=-85, le=-1)] | None = None
    pose_time_threshold_sec: Seconds | None = None
    distraction_critical_sec: Seconds | None = None
    phone_conf_threshold: Confidence | None = None
    phone_time_threshold_sec: Seconds | None = None
    phone_detect_interval: Annotated[int, Field(ge=1, le=30)] | None = None

    jpeg_quality: Annotated[int, Field(ge=45, le=95)] = 75
    video_fps_limit: Annotated[int, Field(ge=5, le=30)] = 30
    telemetry_hz: Annotated[int, Field(ge=3, le=25)] = 10
    neutral_ear: Annotated[float, Field(gt=.1, lt=.8)] | None = None
    neutral_mar: Annotated[float, Field(ge=0, lt=1)] | None = None
    neutral_yaw: Annotated[float, Field(ge=-30, le=30)] | None = None
    neutral_pitch: Annotated[float, Field(ge=-30, le=30)] | None = None
    neutral_roll: Annotated[float, Field(ge=-30, le=30)] | None = None


NEUTRAL_FIELDS = ("neutral_ear", "neutral_mar", "neutral_yaw", "neutral_pitch", "neutral_roll")


class MonitoringSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    config: ConfigUpdateRequest = Field(default_factory=ConfigUpdateRequest)
    show_mesh: bool = True
    show_pose_axes: bool = True
    show_yolo: bool = True

    @model_validator(mode="before")
    @classmethod
    def reject_unknown_config(cls, data):
        if isinstance(data, dict) and isinstance(data.get("config"), dict):
            unsupported = set(data["config"]) - ConfigUpdateRequest.model_fields.keys()
            if unsupported:
                raise ValueError("Unsupported settings: " + ", ".join(sorted(unsupported)))
        return data

    @model_validator(mode="after")
    def validate_order(self):
        complete = {**DEFAULT_CONFIG, **self.config.model_dump(exclude_none=True)}
        if complete["ear_critical_time_sec"] < complete["ear_time_threshold_sec"]:
            raise ValueError("Critical eye duration must be at least the warning duration.")
        if complete["distraction_critical_sec"] < complete["pose_time_threshold_sec"]:
            raise ValueError("Critical distraction duration must be at least the warning duration.")
        count = sum(getattr(self.config, key) is not None for key in NEUTRAL_FIELDS)
        if count not in (0, len(NEUTRAL_FIELDS)):
            raise ValueError("Provide all five neutral reference measurements or clear the profile.")
        return self


def defaults() -> MonitoringSettings:
    return MonitoringSettings(config=ConfigUpdateRequest(**DEFAULT_CONFIG, phone_detect_interval=4))


def settings_path():
    configured = os.environ.get("DRIVESENSE_SETTINGS_PATH")
    return Path(configured) if configured else Path(os.environ.get("DRIVESENSE_DB_PATH", DB_FILE)).with_suffix(".settings.json")


def load_settings() -> MonitoringSettings:
    path = settings_path()
    try:
        return MonitoringSettings.model_validate_json(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return defaults()
    except (OSError, ValidationError) as error:
        logger.warning("Monitoring settings could not be read or validated, using defaults: %s", error)
        return defaults()


def save_settings(settings: MonitoringSettings):
    path = settings_path()
    temporary = None
    try:
        with NamedTemporaryFile(dir=path.parent, delete=False, encoding="utf-8", mode="w", suffix=".tmp") as handle:
            temporary = Path(handle.name)
            handle.write(settings.model_dump_json(exclude_none=True, indent=2))
        os.replace(temporary, path)
    except OSError as error:
        raise HTTPException(503, "Settings could not be saved. Running settings were preserved.") from error
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def current_settings(worker) -> MonitoringSettings:
    return MonitoringSettings(config=ConfigUpdateRequest(**worker.state_machine.config),
                              show_mesh=worker.show_mesh, show_pose_axes=worker.show_pose_axes,
                              show_yolo=worker.show_yolo)


def apply_settings(worker, settings: MonitoringSettings):
    worker.state_machine.update_config({**DEFAULT_CONFIG, "phone_detect_interval": 4, **dict.fromkeys(NEUTRAL_FIELDS), **settings.config.model_dump(exclude_none=True)})
    worker.show_mesh = settings.show_mesh
    worker.show_pose_axes = settings.show_pose_axes
    worker.show_yolo = settings.show_yolo


def get_worker(request: Request):
    worker = getattr(request.app.state, "dashboard_worker", None)
    if worker is None:
        raise HTTPException(503, "Monitoring worker is unavailable.")
    return worker


@router.get("", response_model=MonitoringSettings)
def get_settings(request: Request):
    worker = get_worker(request)
    with worker.lock:
        return current_settings(worker)


@router.get("/defaults", response_model=MonitoringSettings)
def get_defaults():
    return defaults()


@router.put("", response_model=MonitoringSettings)
def update_settings(settings: MonitoringSettings, request: Request):
    worker = get_worker(request)
    with worker.lock:
        save_settings(settings)
        apply_settings(worker, settings)
        return current_settings(worker)


def update_thresholds(worker, update: ConfigUpdateRequest):
    with worker.lock:
        current = current_settings(worker)
        merged = {**current.config.model_dump(exclude_none=True), **update.model_dump(exclude_none=True, exclude_unset=True)}
        try:
            proposed = MonitoringSettings(**{**current.model_dump(exclude={"config"}), "config": merged})
        except ValidationError as error:
            raise HTTPException(422, error.errors(include_context=False, include_input=False)) from error
        save_settings(proposed)
        apply_settings(worker, proposed)
        return dict(worker.state_machine.config)
