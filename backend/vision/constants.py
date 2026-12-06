import numpy as np

# Landmark indices for MediaPipe Face Mesh (468/478 points)

# Left Eye indices [p1, p2, p3, p4, p5, p6]
# p1: inner corner, p4: outer corner, p2 & p3: upper eyelid, p5 & p6: lower eyelid
LEFT_EYE_INDICES = [362, 385, 387, 263, 373, 380]

# Right Eye indices [p1, p2, p3, p4, p5, p6]
# p1: outer corner, p4: inner corner, p2 & p3: upper eyelid, p5 & p6: lower eyelid
RIGHT_EYE_INDICES = [33, 160, 158, 133, 153, 144]

# Mouth indices for MAR (Mouth Aspect Ratio)
# Upper & lower inner lips, left & right corners, plus vertical pairs for stability
MOUTH_CORNER_LEFT = 61
MOUTH_CORNER_RIGHT = 291
MOUTH_TOP = 13
MOUTH_BOTTOM = 14
MOUTH_UPPER_LEFT = 81
MOUTH_LOWER_LEFT = 178
MOUTH_UPPER_RIGHT = 311
MOUTH_LOWER_RIGHT = 402

# Standard 3D facial model points (in mm, anthropometric model coordinates)
# Z axis points out from the face (depth)
MODEL_POINTS_3D = np.array([
    (0.0, 0.0, 0.0),             # Nose tip (index 1)
    (0.0, -330.0, -65.0),         # Chin (index 152)
    (-225.0, 170.0, -135.0),      # Image-left eye corner (index 33)
    (225.0, 170.0, -135.0),       # Image-right eye corner (index 263)
    (-150.0, -150.0, -125.0),     # Image-left mouth corner (index 61)
    (150.0, -150.0, -125.0)       # Image-right mouth corner (index 291)
], dtype=np.float64)

# 2D landmark indices mapping to the 3D model points
POSE_LANDMARK_INDICES = [1, 152, 33, 263, 61, 291]

# Default detection thresholds & parameters
DEFAULT_CONFIG = {
    # Drowsiness detection
    "ear_threshold": 0.22,           # Eye Aspect Ratio threshold (below = closed)
    "ear_time_threshold_sec": 1.5,   # Eyes closed duration to trigger DROWSY
    "ear_critical_time_sec": 3.5,    # Eyes closed duration to trigger CRITICAL

    # Yawn detection
    "mar_threshold": 0.65,           # Mouth Aspect Ratio threshold (above = yawning)
    "mar_time_threshold_sec": 1.8,   # Mouth open duration to trigger YAWN

    # Head pose & distraction detection
    "yaw_threshold_deg": 22.0,       # Turn head left/right past +/-22 degrees
    "pitch_up_threshold_deg": -20.0, # Head tilted up
    "pitch_down_threshold_deg": 20.0,# Head tilted down (e.g. looking at lap/phone)
    "pose_time_threshold_sec": 2.0,  # Looking away duration to trigger DISTRACTED
    "distraction_critical_sec": 4.5, # Prolonged distraction to trigger CRITICAL

    # Phone detection
    "phone_conf_threshold": 0.40,    # YOLO confidence threshold for cell phone
    "phone_time_threshold_sec": 1.2, # Phone visible duration to trigger DISTRACTED

    # Rolling window parameters
    "ear_history_size": 15,          # Rolling smoothing window
    "mar_history_size": 15,
}

# Driver States
STATE_NORMAL = "NORMAL"
STATE_DROWSY = "DROWSY"
STATE_DISTRACTED = "DISTRACTED"
STATE_CRITICAL = "CRITICAL"
