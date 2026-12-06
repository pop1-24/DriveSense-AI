# Computer Vision & Detection Algorithms

This document outlines the computer vision algorithms, mathematical formulations, and signal processing techniques used in **AegisEV Guardian**.

---

## 1. Eye Aspect Ratio (EAR) — Drowsiness & Micro-Sleeps

The Eye Aspect Ratio (EAR) is an invariant metric introduced by Soukupová and Čech (2016) that characterizes eyelid opening from facial landmarks.

### Mathematical Definition
For 6 landmarks around each eye:
- $p_1$: Inner eye corner
- $p_4$: Outer eye corner
- $p_2, p_3$: Upper eyelid points
- $p_5, p_6$: Lower eyelid points

$$\text{EAR} = \frac{\|p_2 - p_6\| + \|p_3 - p_5\|}{2 \cdot \|p_1 - p_4\|}$$

The overall driver EAR is computed as the average of both eyes:
$$\text{EAR}_{\text{avg}} = \frac{\text{EAR}_{\text{left}} + \text{EAR}_{\text{right}}}{2}$$

### MediaPipe Landmark Mapping
In MediaPipe Face Mesh (468/478 points):
- **Left Eye Indices**: $[362, 385, 387, 263, 373, 380]$
- **Right Eye Indices**: $[33, 160, 158, 133, 153, 144]$

### Temporal Hysteresis & Blink Rejection
- **Normal Eye Blink**: A typical human blink lasts between $100\text{ ms}$ and $400\text{ ms}$. If EAR drops below $0.22$ for less than $1.0\text{ s}$, it is rejected as a natural blink.
- **Drowsy Threshold**: When $\text{EAR}_{\text{smoothed}} < 0.22$ continuously for $\ge 1.5\text{ s}$, the system flags **`DROWSY`**.
- **Critical Threshold**: When eyes remain closed for $\ge 3.5\text{ s}$ (or $\ge 2.0\text{ s}$ when vehicle speed exceeds $60\text{ km/h}$), the system escalates to **`CRITICAL`**.
- **Recovery Hysteresis**: De-escalating from `DROWSY` or `CRITICAL` back to `NORMAL` requires at least $600\text{ ms}$ of continuous open-eye readings to prevent alert chattering.

---

## 2. Mouth Aspect Ratio (MAR) — Yawning & Fatigue

To capture yawns without being deceived by speech or smiling, a multi-point vertical-to-horizontal ratio is used.

### Mathematical Definition
Let $p_{\text{left}}$ and $p_{\text{right}}$ denote the mouth corners, and $(p_{\text{top}}, p_{\text{bottom}})$, $(p_{\text{upper\_left}}, p_{\text{lower\_left}})$, and $(p_{\text{upper\_right}}, p_{\text{lower\_right}})$ denote vertical pairs across the lips:

$$\text{MAR} = \frac{\|p_{\text{top}} - p_{\text{bottom}}\| + 0.5 \cdot \left(\|p_{\text{upper\_left}} - p_{\text{lower\_left}}\| + \|p_{\text{upper\_right}} - p_{\text{lower\_right}}\|\right)}{2 \cdot \|p_{\text{left}} - p_{\text{right}}\|}$$

### MediaPipe Landmark Mapping
- **Corner Left**: $61$
- **Corner Right**: $291$
- **Top / Bottom**: $13, 14$
- **Secondary Pairs**: $(81, 178)$ and $(311, 402)$

### Threshold
- $\text{MAR} > 0.65$ sustained for $\ge 1.8\text{ s}$ triggers a yawn alert under `DROWSY`.

---

## 3. Head Pose Estimation (solvePnP) — Gaze Distraction

Head pose estimation measures head orientation in 3D space as a proxy for attention. It uses the **Perspective-n-Point (PnP)** problem.

### 3D Anthropometric Model Points
A canonical 3D model of facial landmarks (in millimeters) is matched to the 2D detected image landmarks:
1. **Nose Tip**: $(0.0, 0.0, 0.0)$ $\rightarrow$ Landmark $1$
2. **Chin**: $(0.0, -330.0, -65.0)$ $\rightarrow$ Landmark $152$
3. **Image-left Eye Corner**: $(-225.0, 170.0, -135.0)$ $\rightarrow$ Landmark $33$
4. **Image-right Eye Corner**: $(225.0, 170.0, -135.0)$ $\rightarrow$ Landmark $263$
5. **Image-left Mouth Corner**: $(-150.0, -150.0, -125.0)$ $\rightarrow$ Landmark $61$
6. **Image-right Mouth Corner**: $(150.0, -150.0, -125.0)$ $\rightarrow$ Landmark $291$

### Camera Intrinsic Matrix
Approximated using frame dimensions $(W \times H)$:
$$K = \begin{bmatrix} W & 0 & W/2 \\ 0 & W & H/2 \\ 0 & 0 & 1 \end{bmatrix}, \quad D = \begin{bmatrix} 0 \\ 0 \\ 0 \\ 0 \end{bmatrix}$$

Using `cv2.solvePnP(MODEL_POINTS_3D, landmarks_2D, K, D, flags=cv2.SOLVEPNP_ITERATIVE)`:
- Returns rotation vector $r_{\text{vec}}$ and translation vector $t_{\text{vec}}$.
- $r_{\text{vec}}$ is converted to a $3 \times 3$ rotation matrix $R$ using `cv2.Rodrigues`.
- Euler angles (pitch, yaw, roll) are measured relative to a frontal face. The reference rotates the face model's upward Y and forward Z axes into OpenCV camera coordinates.

### Gaze Thresholds
- **Yaw (Looking Left / Right)**: $|\text{Yaw}| > 22^\circ$ for $> 2.0\text{ s} \implies$ **`DISTRACTED`**.
- **Pitch (Looking Down / Up)**: $\text{Pitch} > 20^\circ$ (looking down at lap) or $\text{Pitch} < -20^\circ$ (looking up) for $> 2.0\text{ s} \implies$ **`DISTRACTED`**.
- **Prolonged Distraction**: Sustained for $> 4.5\text{ s} \implies$ **`CRITICAL`**.

### 3D Projection Vector
Using `cv2.projectPoints`, 3D coordinate axes are projected from the nose tip onto the 2D frame:
- **Red Line**: X-axis (Lateral)
- **Green Line**: Y-axis (Vertical)
- **Cyan Vector**: Z-axis (Forward gaze direction pointing out from the driver's face)

---

## 4. Mobile Phone Detection (YOLOv8n)

A lightweight convolutional neural network (**YOLOv8n**, nano architecture) detects mobile phone in-cabin distractions:
- **Model**: `yolov8n.pt` ($6.2\text{ MB}$, pre-trained on COCO).
- **Target Class**: Class $67$ (`cell phone`).
- **Confidence Threshold**: $\ge 0.40$.
- **Performance Optimization**: Phone inference uses a 320 px input and runs once every four eligible frames. A result is reused between scheduled inferences and cleared on failure or loss of tracking. Actual throughput depends on hardware and what the pipeline processes. See the [Windows baseline](IMPLEMENTATION_PLAN.md#verified-windows-baseline) for measured samples.
- **State Transition**: When a cell phone is detected for $\ge 1.2\text{ s}$, the system transitions to **`DISTRACTED`**.

---

## 5. Summary Table of Default Thresholds

| Parameter | Default Value | Unit | Purpose |
|---|---|---|---|
| `ear_threshold` | $0.22$ | ratio | Eyes closed boundary |
| `ear_time_threshold_sec` | $1.5$ | seconds | Drowsy alert trigger |
| `ear_critical_time_sec` | $3.5$ | seconds | Critical emergency trigger |
| `mar_threshold` | $0.65$ | ratio | Yawn detection boundary |
| `mar_time_threshold_sec` | $1.8$ | seconds | Yawn duration trigger |
| `yaw_threshold_deg` | $22.0$ | degrees | Off-road left/right turn |
| `pitch_down_threshold_deg` | $20.0$ | degrees | Off-road downward pitch (lap/phone) |
| `pose_time_threshold_sec` | $2.0$ | seconds | Distraction alert trigger |
| `distraction_critical_sec` | $4.5$ | seconds | Sustained distraction critical trigger |
| `phone_conf_threshold` | $0.40$ | confidence | YOLO phone filter |
| `phone_time_threshold_sec` | $1.2$ | seconds | Phone distraction trigger |


## Phase 5–6 evidence and state rules

MediaPipe switches to video tracking and looks for up to two faces. A second detected face makes that observation ambiguous. Face geometry must span at least 35 pixels in both axes. A sampled mean intensity below 18 or above 240 marks degraded lighting. Each landmark group must stay inside the image with usable horizontal separation. Eye readings require both sides and an absolute EAR difference of at most 0.12. The mouth signal can remain usable when an eye measurement fails. solvePnP rejects poor reprojections and implausible poses. Pose uses the unmirrored capture coordinates, and head orientation is a proxy that does not measure gaze.

Elapsed-time exponential smoothing uses time constants of 0.10 s for EAR, 0.18 s for MAR and 0.16 s for head angles. Recovery margins are +0.025 EAR, −0.05 MAR and 4° toward neutral for head angle. Brief movements must still meet their persistence thresholds. A missing reading clears its filter and persistence timer. A gap greater than 0.75 s interrupts all persistence and closes any active alert at the last observed sample. There is a 0.6 s recovery hold when evidence remains valid and a 0.5 s minimum logged alert duration after activation. Session end caps active alert duration at the last observation.

PERCLOS is the closed-eye duration divided by valid observed eye time over the last 60 seconds. Only intervals between consecutive valid samples count. It needs at least 15 valid seconds and 70% coverage of the elapsed window, and the current eye signal must be valid. It describes a camera-derived signal. Yawn candidates use the MAR persistence threshold, at most one count per sustained opening and a three-second cooldown between counted episodes. The signal can still confuse sustained speech or laughter with yawning.

The phone model filters for COCO cell-phone class 67 and the configured confidence. It uses 320 px inference. A single fresh box is lightly stabilized when its previous box overlaps by at least 50% intersection-over-union. A cached result represents at most 0.60 s since its source frame, including when the result was clear. The UI distinguishes a visible phone, a sustained phone alert, and a proximity estimate based on the box center and expanded face bounds. Proximity never changes alert severity. Visible phones can be mounted or held by someone else.

The alert policy uses the default thresholds in the earlier table. A simulated speed over 60 km/h can upgrade eye closure after 2.0 s. Any two sustained eye, head and phone warnings can also upgrade to critical after 1.5 s of overlap. Concurrent cues stay visible, while event history keeps a single dominant alert segment. Sustained mouth opening does not contribute to combined critical escalation. The cockpit confirms a clear state only when all assessed signals are valid. The existing stored session score remains an event-count heuristic and the EV safety response remains a software simulation.

Calibration accepts at least 20 unique stable frontal webcam samples over at least four seconds with no active unsafe cues. Saved browser medians can be applied explicitly in Settings. After saving settings, the EAR cutoff is the smaller of the configured threshold and 75% of neutral EAR. Neutral yaw, pitch and roll shift the pose origin. Neutral MAR is a reference for review. Clearing applied calibration and saving settings restores the default reference. Poor lighting, glasses, occlusions and extreme poses still require stationary validation with representative footage.



## Phase 7 verification boundary

Synthetic state-machine tests and controlled browser fixtures verify event persistence, unavailable-signal handling and state transitions. No held-out labelled driver clips were available. See the [evaluation workflow](PERFORMANCE_BENCHMARKS.md#detection-evaluation-procedure) and the [stationary webcam checks](DEMO_GUIDE.md#troubleshooting-and-manual-acceptance).

## Browser measurements

Browser EAR and MAR reuse the Python landmark groups in pixel coordinates. Browser pose uses a MediaPipe transformation matrix, while Python uses solvePnP. Browser phone presence uses the EfficientDet COCO cell-phone class, while Python uses YOLOv8. Both apply elapsed-time rules and avoid confirming normal state when required observations are absent. See [browser thresholds and storage](BROWSER_AI_ARCHITECTURE.md).
