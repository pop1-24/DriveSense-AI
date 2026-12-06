from functools import lru_cache

import cv2
import numpy as np
from typing import Tuple, List, Optional, Dict
from backend.vision.constants import (
    MODEL_POINTS_3D,
    POSE_LANDMARK_INDICES,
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
)


def euclidean_distance(p1: np.ndarray, p2: np.ndarray) -> float:
    """Compute Euclidean distance between two 2D/3D points."""
    return float(np.linalg.norm(p1 - p2))


def calculate_ear(eye_points: List[np.ndarray]) -> float:
    """
    Calculate Eye Aspect Ratio (EAR) from 6 coordinate points:
    [p1, p2, p3, p4, p5, p6]
    p1: inner corner, p4: outer corner
    p2 & p3: upper eyelid, p5 & p6: lower eyelid
    """
    if len(eye_points) != 6:
        return 0.0

    p1, p2, p3, p4, p5, p6 = eye_points

    # Vertical distances between eyelids
    dist_a = euclidean_distance(p2, p6)
    dist_b = euclidean_distance(p3, p5)

    # Horizontal distance between corners
    dist_c = euclidean_distance(p1, p4)

    if dist_c < 1e-6:
        return 0.0

    ear = (dist_a + dist_b) / (2.0 * dist_c)
    return float(ear)


def calculate_mar(mouth_dict: Dict[str, np.ndarray]) -> float:
    """
    Calculate Mouth Aspect Ratio (MAR) using multi-point lip geometry:
    Vertical distance / Horizontal distance between corners.
    """
    corner_left = mouth_dict.get("corner_left")
    corner_right = mouth_dict.get("corner_right")
    top = mouth_dict.get("top")
    bottom = mouth_dict.get("bottom")
    upper_left = mouth_dict.get("upper_left")
    lower_left = mouth_dict.get("lower_left")
    upper_right = mouth_dict.get("upper_right")
    lower_right = mouth_dict.get("lower_right")

    if any(p is None for p in [corner_left, corner_right, top, bottom]):
        return 0.0

    # Horizontal distance
    dist_horiz = euclidean_distance(corner_left, corner_right)
    if dist_horiz < 1e-6:
        return 0.0

    # Primary vertical distance
    dist_vert_center = euclidean_distance(top, bottom)

    # Secondary vertical distances if available for smoother curve
    if upper_left is not None and lower_left is not None and upper_right is not None and lower_right is not None:
        dist_vert_left = euclidean_distance(upper_left, lower_left)
        dist_vert_right = euclidean_distance(upper_right, lower_right)
        total_vert = dist_vert_center + 0.5 * (dist_vert_left + dist_vert_right)
        mar = total_vert / (2.0 * dist_horiz)
    else:
        mar = dist_vert_center / dist_horiz

    return float(mar)


@lru_cache(maxsize=8)
def get_camera_matrix(width: int, height: int) -> Tuple[np.ndarray, np.ndarray]:
    """Estimate camera intrinsic matrix and zero distortion coefficients."""
    focal_length = float(width)
    center = (width / 2.0, height / 2.0)
    camera_matrix = np.array([
        [focal_length, 0.0, center[0]],
        [0.0, focal_length, center[1]],
        [0.0, 0.0, 1.0]
    ], dtype=np.float64)
    dist_coeffs = np.zeros((4, 1), dtype=np.float64)
    return camera_matrix, dist_coeffs


def estimate_head_pose(
    landmarks_2d: np.ndarray,
    img_w: int,
    img_h: int
) -> Tuple[bool, float, float, float, Optional[np.ndarray], Optional[np.ndarray]]:
    """
    Estimate head pose (Pitch, Yaw, Roll in degrees) using cv2.solvePnP.
    Returns: (success, pitch, yaw, roll, rvec, tvec)
    """
    if landmarks_2d.shape != (6, 2) or not np.isfinite(landmarks_2d).all():
        return False, 0.0, 0.0, 0.0, None, None

    camera_matrix, dist_coeffs = get_camera_matrix(img_w, img_h)

    image_points = landmarks_2d.astype(np.float64)

    success, rvec, tvec = cv2.solvePnP(
        MODEL_POINTS_3D,
        image_points,
        camera_matrix,
        dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE
    )

    if not success or not np.isfinite(rvec).all() or not np.isfinite(tvec).all() or tvec[2, 0] <= 0:
        return False, 0.0, 0.0, 0.0, None, None

    # Convert rotation vector to rotation matrix
    rmat, _ = cv2.Rodrigues(rvec)

    # Neutral faces have model Y up and Z toward the camera.
    # Express angles relative to that frontal reference.
    rmat = rmat @ np.diag([1.0, -1.0, -1.0])

    # Compute Euler angles from rotation matrix
    sy = np.sqrt(rmat[0, 0] * rmat[0, 0] + rmat[1, 0] * rmat[1, 0])
    singular = sy < 1e-6

    if not singular:
        x = np.arctan2(rmat[2, 1], rmat[2, 2])
        y = np.arctan2(-rmat[2, 0], sy)
        z = np.arctan2(rmat[1, 0], rmat[0, 0])
    else:
        x = np.arctan2(-rmat[1, 2], rmat[1, 1])
        y = np.arctan2(-rmat[2, 0], sy)
        z = 0.0

    # Convert radians to degrees
    pitch = float(np.degrees(x))
    yaw = float(np.degrees(y))
    roll = float(np.degrees(z))

    projected, _ = cv2.projectPoints(MODEL_POINTS_3D, rvec, tvec, camera_matrix, dist_coeffs)
    error = np.sqrt(np.mean(np.sum((projected.reshape(-1, 2) - image_points) ** 2, axis=1)))
    eye_span = np.linalg.norm(image_points[2] - image_points[3])
    if error > max(4.0, .22 * eye_span) or max(abs(pitch), abs(yaw), abs(roll)) > 80:
        return False, 0.0, 0.0, 0.0, None, None

    return True, pitch, yaw, roll, rvec, tvec


def draw_head_pose_axes(
    frame: np.ndarray,
    rvec: np.ndarray,
    tvec: np.ndarray,
    camera_matrix: np.ndarray,
    dist_coeffs: np.ndarray,
    length: float = 60.0
) -> np.ndarray:
    """
    Project 3D coordinate axes from the nose tip onto the 2D image plane:
    - X (Right) -> Red
    - Y (Down)  -> Green
    - Z (Outward / Forward gaze) -> Cyan/Blue
    """
    if rvec is None or tvec is None:
        return frame

    # 3D points for axes origin and 3 axis endpoints
    axis_points_3d = np.array([
        (0.0, 0.0, 0.0),          # Origin (Nose)
        (length, 0.0, 0.0),        # X-axis (Right)
        (0.0, length, 0.0),        # Y-axis (Down)
        (0.0, 0.0, length * 1.5)   # Z-axis (Forward gaze)
    ], dtype=np.float64)

    img_points, _ = cv2.projectPoints(
        axis_points_3d, rvec, tvec, camera_matrix, dist_coeffs
    )

    p_origin = tuple(img_points[0].ravel().astype(int))
    p_x = tuple(img_points[1].ravel().astype(int))
    p_y = tuple(img_points[2].ravel().astype(int))
    p_z = tuple(img_points[3].ravel().astype(int))

    # Draw colored lines
    cv2.line(frame, p_origin, p_x, (0, 0, 255), 2, cv2.LINE_AA)     # Red: X
    cv2.line(frame, p_origin, p_y, (0, 255, 0), 2, cv2.LINE_AA)     # Green: Y
    cv2.line(frame, p_origin, p_z, (255, 255, 0), 3, cv2.LINE_AA)   # Cyan: Gaze vector (Z)

    return frame
