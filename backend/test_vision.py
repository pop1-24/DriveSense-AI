import cv2
import time
import argparse
import numpy as np
from typing import Optional

from backend.vision.face_mesh import FaceMeshDetector
from backend.vision.detector import PhoneDetector
from backend.vision.state_machine import (
    DriverStateMachine,
    STATE_NORMAL,
    STATE_DROWSY,
    STATE_DISTRACTED,
    STATE_CRITICAL,
)
from backend.vision.constants import DEFAULT_CONFIG


def draw_hud(
    frame: np.ndarray,
    telemetry: dict,
    fps: float,
    show_mesh: bool,
    show_pose: bool,
    show_yolo: bool,
) -> np.ndarray:
    """
    Renders an EV Driver Monitoring HUD on top of the OpenCV frame.
    """
    h, w, _ = frame.shape
    state = telemetry["state"]
    alert_msg = telemetry["alert_message"]
    ear = telemetry["ear"]
    mar = telemetry["mar"]
    pitch = telemetry["pitch"]
    yaw = telemetry["yaw"]
    roll = telemetry["roll"]

    # State colors (BGR)
    color_map = {
        STATE_NORMAL: (50, 180, 50),       # Green
        STATE_DROWSY: (0, 165, 255),       # Amber / Orange
        STATE_DISTRACTED: (0, 120, 255),   # Orange-Red
        STATE_CRITICAL: (0, 0, 255),       # Bright Red
    }
    state_color = color_map.get(state, (200, 200, 200))

    # Flashing effect for critical state
    if state == STATE_CRITICAL and int(time.time() * 4) % 2 == 0:
        cv2.rectangle(frame, (0, 0), (w, h), (0, 0, 255), 8)

    # Top Status Banner
    banner_height = 55
    cv2.rectangle(frame, (0, 0), (w, banner_height), (20, 20, 25), -1)
    cv2.line(frame, (0, banner_height), (w, banner_height), state_color, 2)

    # Status pill
    cv2.rectangle(frame, (15, 10), (190, 45), state_color, -1)
    cv2.putText(
        frame,
        state,
        (25, 36),
        cv2.FONT_HERSHEY_DUPLEX,
        0.75,
        (255, 255, 255),
        2,
        cv2.LINE_AA,
    )

    # Alert message text
    cv2.putText(
        frame,
        alert_msg,
        (210, 36),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.65,
        (255, 255, 255),
        1,
        cv2.LINE_AA,
    )

    # FPS counter in top-right
    fps_text = f"FPS: {fps:.1f}"
    cv2.putText(
        frame,
        fps_text,
        (w - 120, 36),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (0, 255, 255),
        1,
        cv2.LINE_AA,
    )

    # Left Telemetry Panel (EAR, MAR, Pose)
    panel_w = 230
    panel_h = 190
    panel_x = 15
    panel_y = banner_height + 15
    overlay = frame.copy()
    cv2.rectangle(overlay, (panel_x, panel_y), (panel_x + panel_w, panel_y + panel_h), (15, 15, 20), -1)
    cv2.addWeighted(overlay, 0.75, frame, 0.25, 0, frame)
    cv2.rectangle(frame, (panel_x, panel_y), (panel_x + panel_w, panel_y + panel_h), (60, 60, 70), 1)

    # EAR meter
    ear_thresh = DEFAULT_CONFIG["ear_threshold"]
    cv2.putText(frame, f"EAR: {ear:.3f} (thr: {ear_thresh})", (panel_x + 10, panel_y + 25), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (220, 220, 220), 1)
    bar_w = 190
    bar_h = 12
    bar_x = panel_x + 10
    bar_y = panel_y + 35
    cv2.rectangle(frame, (bar_x, bar_y), (bar_x + bar_w, bar_y + bar_h), (40, 40, 40), -1)
    ear_fill = int(min(1.0, max(0.0, ear / 0.45)) * bar_w)
    ear_col = (0, 255, 0) if ear >= ear_thresh else (0, 0, 255)
    cv2.rectangle(frame, (bar_x, bar_y), (bar_x + ear_fill, bar_y + bar_h), ear_col, -1)
    # Threshold marker
    thr_x = int(bar_x + (ear_thresh / 0.45) * bar_w)
    cv2.line(frame, (thr_x, bar_y - 2), (thr_x, bar_y + bar_h + 2), (0, 255, 255), 2)

    # MAR meter
    mar_thresh = DEFAULT_CONFIG["mar_threshold"]
    cv2.putText(frame, f"MAR: {mar:.3f} (thr: {mar_thresh})", (panel_x + 10, panel_y + 70), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (220, 220, 220), 1)
    mar_bar_y = panel_y + 80
    cv2.rectangle(frame, (bar_x, mar_bar_y), (bar_x + bar_w, mar_bar_y + bar_h), (40, 40, 40), -1)
    mar_fill = int(min(1.0, max(0.0, mar / 1.0)) * bar_w)
    mar_col = (0, 255, 0) if mar <= mar_thresh else (0, 165, 255)
    cv2.rectangle(frame, (bar_x, mar_bar_y), (bar_x + mar_fill, mar_bar_y + bar_h), mar_col, -1)
    mar_thr_x = int(bar_x + (mar_thresh / 1.0) * bar_w)
    cv2.line(frame, (mar_thr_x, mar_bar_y - 2), (mar_thr_x, mar_bar_y + bar_h + 2), (0, 255, 255), 2)

    # Head Pose readouts
    cv2.putText(frame, f"Pitch (up/dn): {pitch:+.1f} deg", (panel_x + 10, panel_y + 115), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)
    cv2.putText(frame, f"Yaw (L/R):    {yaw:+.1f} deg", (panel_x + 10, panel_y + 135), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)
    cv2.putText(frame, f"Roll (tilt):   {roll:+.1f} deg", (panel_x + 10, panel_y + 155), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)
    phone_str = "DETECTED!" if telemetry["phone_detected"] else "None"
    phone_col = (0, 0, 255) if telemetry["phone_detected"] else (150, 150, 150)
    cv2.putText(frame, f"Phone: {phone_str}", (panel_x + 10, panel_y + 175), cv2.FONT_HERSHEY_SIMPLEX, 0.45, phone_col, 1)

    # Bottom Instructions Bar
    cv2.putText(
        frame,
        f"[Q] Quit | [M] Mesh: {'ON' if show_mesh else 'OFF'} | [P] 3D Pose: {'ON' if show_pose else 'OFF'} | [Y] YOLO Phone: {'ON' if show_yolo else 'OFF'}",
        (15, h - 15),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.45,
        (180, 180, 180),
        1,
        cv2.LINE_AA,
    )

    return frame


def generate_synthetic_frame(
    step_idx: int,
    w: int = 640,
    h: int = 480,
) -> np.ndarray:
    """Generate a clean synthetic cockpit camera view if no webcam is available."""
    frame = np.full((h, w, 3), 30, dtype=np.uint8)

    # Draw simple driver silhouette
    center_x, center_y = w // 2, h // 2
    cv2.ellipse(frame, (center_x, center_y + 10), (100, 130), 0, 0, 360, (60, 60, 70), -1)

    # Eyes
    eye_offset = 35
    eye_y = center_y - 20
    is_closed = (step_idx // 60) % 3 == 1  # periodic blink/closed
    if is_closed:
        cv2.line(frame, (center_x - eye_offset - 15, eye_y), (center_x - eye_offset + 15, eye_y), (200, 200, 200), 2)
        cv2.line(frame, (center_x + eye_offset - 15, eye_y), (center_x + eye_offset + 15, eye_y), (200, 200, 200), 2)
    else:
        cv2.circle(frame, (center_x - eye_offset, eye_y), 10, (200, 200, 200), -1)
        cv2.circle(frame, (center_x + eye_offset, eye_y), 10, (200, 200, 200), -1)

    # Mouth
    is_yawn = (step_idx // 60) % 4 == 2
    mouth_y = center_y + 60
    if is_yawn:
        cv2.ellipse(frame, (center_x, mouth_y), (15, 30), 0, 0, 360, (20, 20, 30), -1)
    else:
        cv2.ellipse(frame, (center_x, mouth_y), (25, 8), 0, 0, 360, (100, 100, 110), -1)

    cv2.putText(
        frame,
        "SYNTHETIC CAMERA FEED (NO PHYSICAL WEBCAM)",
        (w // 2 - 190, 80),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.5,
        (0, 200, 255),
        1,
        cv2.LINE_AA,
    )
    return frame


def main():
    parser = argparse.ArgumentParser(description="Standalone Vision Pipeline Tester")
    parser.add_argument("--camera", type=int, default=0, help="Webcam device index (default: 0)")
    parser.add_argument("--video", type=str, default=None, help="Path to video file (optional)")
    parser.add_argument("--synthetic", action="store_true", help="Force synthetic test feed")
    parser.add_argument("--no-yolo", action="store_true", help="Disable YOLO phone detector")
    args = parser.parse_args()

    print("===============================================================")
    print("  AI DRIVER MONITORING SYSTEM — VISION PIPELINE TEST HARNESS   ")
    print("===============================================================")
    print(f"Initializing FaceMeshDetector and PhoneDetector...")

    face_detector = FaceMeshDetector()
    phone_detector = PhoneDetector() if not args.no_yolo else None
    state_machine = DriverStateMachine()

    cap = None
    use_synthetic = args.synthetic

    if not use_synthetic:
        source = args.video if args.video else args.camera
        print(f"Opening video source: {source}...")
        cap = cv2.VideoCapture(source)
        if not cap.isOpened():
            print(f"[WARN] Unable to open camera {source}. Falling back to synthetic test feed.")
            use_synthetic = True

    show_mesh = True
    show_pose = True
    show_yolo = not args.no_yolo

    print("\nStarting stream. Press 'q' or 'ESC' in the video window to quit.")
    print("Controls: [M] Toggle Mesh | [P] Toggle 3D Pose | [Y] Toggle YOLO Phone\n")

    prev_time = time.time()
    frame_count = 0

    try:
        while True:
            cur_time = time.time()
            fps = 1.0 / max(1e-5, (cur_time - prev_time))
            prev_time = cur_time

            if use_synthetic:
                frame = generate_synthetic_frame(frame_count)
                time.sleep(0.03)  # ~30 FPS
            else:
                ret, frame = cap.read()
                if not ret:
                    print("End of video stream or failed to grab frame.")
                    break

            frame_count += 1

            # 1. MediaPipe Face Mesh processing
            mesh_res = face_detector.process(frame)

            # 2. Phone detection via YOLOv8n
            phone_detected = False
            phone_detections = []
            if show_yolo and phone_detector:
                phone_detections = phone_detector.detect(frame)
                phone_detected = len(phone_detections) > 0

            # 3. State Machine evaluation
            telemetry = state_machine.process(
                raw_ear=mesh_res.ear if mesh_res.face_detected else 0.35,
                raw_mar=mesh_res.mar if mesh_res.face_detected else 0.20,
                pitch=mesh_res.pitch,
                yaw=mesh_res.yaw,
                roll=mesh_res.roll,
                phone_detected=phone_detected,
                vehicle_speed=75.0,  # Simulated cruising speed
            )

            # 4. Draw annotations
            if mesh_res.face_detected:
                frame = face_detector.draw_overlays(
                    frame, mesh_res, show_mesh=show_mesh, show_pose_axes=show_pose
                )

            if show_yolo and phone_detector and phone_detections:
                frame = phone_detector.draw_detections(frame, phone_detections)

            # Draw HUD
            frame = draw_hud(frame, telemetry, fps, show_mesh, show_pose, show_yolo)

            # Check completed events
            events = state_machine.pop_completed_events()
            for evt in events:
                print(f"[EVENT LOGGED] {evt.event_type} | Duration: {evt.duration_sec:.2f}s | Peak: {evt.peak_metric_value:.2f} | Speed: {evt.vehicle_speed_at_start:.0f} km/h")

            # Display in OpenCV window
            cv2.imshow("AegisEV Driver Monitoring System - Vision Pipeline", frame)

            key = cv2.waitKey(1) & 0xFF
            if key == ord("q") or key == 27:
                break
            elif key == ord("m"):
                show_mesh = not show_mesh
            elif key == ord("p"):
                show_pose = not show_pose
            elif key == ord("y"):
                show_yolo = not show_yolo

    except KeyboardInterrupt:
        print("\nStopping vision test...")
    finally:
        if cap:
            cap.release()
        cv2.destroyAllWindows()
        face_detector.close()
        print("Cleanup completed.")


if __name__ == "__main__":
    main()
