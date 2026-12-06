import os
import urllib.request
import time
import numpy as np
import cv2
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from dataclasses import dataclass
from typing import Optional, Dict, Any, List

from backend.vision.constants import (
    LEFT_EYE_INDICES,
    RIGHT_EYE_INDICES,
    MOUTH_TOP,
    MOUTH_BOTTOM,
    MOUTH_CORNER_LEFT,
    MOUTH_CORNER_RIGHT,
    MOUTH_UPPER_LEFT,
    MOUTH_LOWER_LEFT,
    MOUTH_UPPER_RIGHT,
    MOUTH_LOWER_RIGHT,
    POSE_LANDMARK_INDICES,
)
from backend.vision.metrics import (
    calculate_ear,
    calculate_mar,
    estimate_head_pose,
    draw_head_pose_axes,
    get_camera_matrix,
)

MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
DEFAULT_MODEL_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "models_assets",
    "face_landmarker.task",
)


@dataclass
class FaceMeshResult:
    face_detected: bool
    ear: float | None = None
    ear_left: float | None = None
    ear_right: float | None = None
    mar: float | None = None
    pitch: float = 0.0
    yaw: float = 0.0
    roll: float = 0.0
    landmarks_px: Optional[np.ndarray] = None
    rvec: Optional[np.ndarray] = None
    tvec: Optional[np.ndarray] = None
    blendshapes: Optional[Dict[str, float]] = None
    quality: str | None = None
    bounds: tuple[float, float, float, float] | None = None


class FaceMeshDetector:
    def __init__(self, model_path: Optional[str] = None):
        self.model_path = model_path or DEFAULT_MODEL_PATH
        self._ensure_model_exists()

        base_options = python.BaseOptions(model_asset_path=self.model_path)
        options = vision.FaceLandmarkerOptions(
            base_options=base_options,
            num_faces=2,
            running_mode=vision.RunningMode.VIDEO,
        )
        self.landmarker = vision.FaceLandmarker.create_from_options(options)
        self.last_timestamp_ms = -1

    def _ensure_model_exists(self):
        if not os.path.exists(self.model_path):
            os.makedirs(os.path.dirname(self.model_path), exist_ok=True)
            print(f"[FaceMeshDetector] Downloading model asset to {self.model_path}...")
            urllib.request.urlretrieve(MODEL_URL, self.model_path)
            print("[FaceMeshDetector] Model downloaded successfully.")

    def process(self, frame_bgr: np.ndarray, timestamp: float | None = None) -> FaceMeshResult:
        """Track one unambiguous in-frame face, retaining independent signal validity."""
        if frame_bgr is None or frame_bgr.ndim != 3 or frame_bgr.shape[2] != 3 or not frame_bgr.size:
            return FaceMeshResult(False, quality="invalid_frame")

        h, w = frame_bgr.shape[:2]
        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)
        clock = time.monotonic() if timestamp is None else timestamp
        stamp = max(self.last_timestamp_ms + 1, int(clock * 1000))
        self.last_timestamp_ms = stamp
        faces = self.landmarker.detect_for_video(mp_image, stamp).face_landmarks
        if len(faces) > 1:
            return FaceMeshResult(False, quality="face_ambiguous")
        if not faces:
            light = frame_bgr[::16, ::16].mean()
            return FaceMeshResult(False, quality="lighting_degraded" if light < 18 or light > 240 else "face_missing")

        points = np.array([(lm.x * w, lm.y * h) for lm in faces[0]], dtype=np.float32)
        if not np.isfinite(points).all():
            return FaceMeshResult(False, quality="landmarks_unreliable")
        x0, y0 = points.min(axis=0)
        x1, y1 = points.max(axis=0)
        region = frame_bgr[max(0, int(y0)):min(h, int(y1)), max(0, int(x0)):min(w, int(x1)):4]
        if not region.size or x1 - x0 < 35 or y1 - y0 < 35:
            return FaceMeshResult(False, quality="landmarks_unreliable")
        light = region.mean()
        if light < 18 or light > 240:
            return FaceMeshResult(False, quality="lighting_degraded")

        def usable(landmarks, a, b, min_span):
            return (np.all(landmarks >= 2) and np.all(landmarks[:, 0] < w - 2)
                    and np.all(landmarks[:, 1] < h - 2)
                    and np.linalg.norm(landmarks[a] - landmarks[b]) >= min_span)

        left = points[LEFT_EYE_INDICES]
        right = points[RIGHT_EYE_INDICES]
        ear_left = calculate_ear(left) if usable(left, 0, 3, 6) else None
        ear_right = calculate_ear(right) if usable(right, 0, 3, 6) else None
        ear = None
        if ear_left is not None and ear_right is not None and abs(ear_left - ear_right) <= .12:
            ear = (ear_left + ear_right) / 2

        mouth = {key: points[index] for key, index in (
            ("corner_left", MOUTH_CORNER_LEFT), ("corner_right", MOUTH_CORNER_RIGHT),
            ("top", MOUTH_TOP), ("bottom", MOUTH_BOTTOM), ("upper_left", MOUTH_UPPER_LEFT),
            ("lower_left", MOUTH_LOWER_LEFT), ("upper_right", MOUTH_UPPER_RIGHT), ("lower_right", MOUTH_LOWER_RIGHT),
        )}
        mar = calculate_mar(mouth) if usable(np.array(list(mouth.values())), 0, 1, 8) else None
        pose_points = points[POSE_LANDMARK_INDICES]
        pose_ok, pitch, yaw, roll, rvec, tvec = (
            estimate_head_pose(pose_points, w, h) if usable(pose_points, 2, 3, 12)
            else (False, 0.0, 0.0, 0.0, None, None)
        )
        return FaceMeshResult(
            face_detected=True, ear=ear, ear_left=ear_left, ear_right=ear_right, mar=mar,
            pitch=pitch, yaw=yaw, roll=roll, landmarks_px=points,
            rvec=rvec if pose_ok else None, tvec=tvec if pose_ok else None,
            bounds=(float(x0), float(y0), float(x1), float(y1)),
            quality="pose_unavailable" if not pose_ok else "landmarks_unreliable" if ear is None or mar is None else None,
        )

    def draw_overlays(
        self,
        frame: np.ndarray,
        result: FaceMeshResult,
        show_mesh: bool = True,
        show_pose_axes: bool = True,
    ) -> np.ndarray:
        """
        Draw visual HUD annotations on the OpenCV frame:
        - Eye contours
        - Mouth contour
        - 3D Head orientation axis
        """
        if not (show_mesh or show_pose_axes) or not result.face_detected or result.landmarks_px is None:
            return frame

        h, w, _ = frame.shape
        pts = result.landmarks_px.astype(np.int32)

        if show_mesh:
            # Draw eyes
            cv2.polylines(frame, [pts[LEFT_EYE_INDICES]], isClosed=True, color=(0, 255, 255), thickness=1, lineType=cv2.LINE_AA)
            cv2.polylines(frame, [pts[RIGHT_EYE_INDICES]], isClosed=True, color=(0, 255, 255), thickness=1, lineType=cv2.LINE_AA)

            # Draw mouth
            mouth_indices = [
                MOUTH_CORNER_LEFT, MOUTH_UPPER_LEFT, MOUTH_TOP, MOUTH_UPPER_RIGHT,
                MOUTH_CORNER_RIGHT, MOUTH_LOWER_RIGHT, MOUTH_BOTTOM, MOUTH_LOWER_LEFT
            ]
            cv2.polylines(frame, [pts[mouth_indices]], isClosed=True, color=(255, 128, 0), thickness=1, lineType=cv2.LINE_AA)

            # Highlight landmark points
            for idx in [MOUTH_TOP, MOUTH_BOTTOM, POSE_LANDMARK_INDICES[0], POSE_LANDMARK_INDICES[1]]:
                cv2.circle(frame, tuple(pts[idx]), 2, (0, 255, 0), -1)

        if show_pose_axes and result.rvec is not None and result.tvec is not None:
            camera_matrix, dist_coeffs = get_camera_matrix(w, h)
            draw_head_pose_axes(frame, result.rvec, result.tvec, camera_matrix, dist_coeffs, length=60.0)

        return frame

    def close(self):
        self.landmarker.close()
