import os
import math
import time
import cv2
import numpy as np
from typing import List, Dict, Any, Optional
from ultralytics import YOLO

DEFAULT_YOLO_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "models_assets",
    "yolov8n.pt",
)

CELL_PHONE_CLASS_ID = 67  # COCO dataset class index for 'cell phone'


class PhoneDetector:
    def __init__(
        self,
        model_path: Optional[str] = None,
        conf_threshold: float = 0.40,
        detect_interval: int = 4,
    ):
        self.model_path = model_path or DEFAULT_YOLO_PATH
        self.conf_threshold = conf_threshold
        self.detect_interval = detect_interval
        self.frame_counter = 0
        self.inference_count = 0

        # Load the packaged model once for this worker.
        try:
            self.model = YOLO(self.model_path)
            self.is_loaded = True
            print(f"[PhoneDetector] Loaded YOLOv8n from {self.model_path}")
        except Exception as e:
            print(f"[PhoneDetector] Error loading YOLOv8n: {e}")
            self.model = None
            self.is_loaded = False

        self.last_detections: List[Dict[str, Any]] = []
        self.last_inference_ok = False
        self.last_result_time: float | None = None
        self.max_result_age_sec = .60
        self.image_size = 320

    def detect(self, frame: np.ndarray, timestamp: float | None = None) -> List[Dict[str, Any]]:
        """
        Run inference every `detect_interval` frames to conserve CPU,
        retaining prior detections between intervals.
        """
        if not self.is_loaded or self.model is None:
            return []

        now = time.monotonic() if timestamp is None else timestamp
        if self.last_result_time is not None and (now < self.last_result_time or now - self.last_result_time > self.max_result_age_sec):
            self.last_detections = []
            self.last_inference_ok = False
        run_inference = self.frame_counter % self.detect_interval == 0
        self.frame_counter += 1
        if not run_inference:
            return self.last_detections

        self.inference_count += 1
        try:
            # Run inference on resized frame for high throughput
            # Classes=[67] filters specifically for 'cell phone'
            results = self.model(
                frame,
                classes=[CELL_PHONE_CLASS_ID],
                conf=self.conf_threshold,
                verbose=False,
                imgsz=self.image_size,
            )

            detections = []
            if results and len(results) > 0:
                boxes = results[0].boxes
                for box in boxes:
                    x1, y1, x2, y2 = box.xyxy[0].cpu().numpy().tolist()
                    conf = float(box.conf[0].cpu().numpy())
                    cls_id = int(box.cls[0].cpu().numpy())
                    if cls_id != CELL_PHONE_CLASS_ID or not all(math.isfinite(value) for value in (x1, y1, x2, y2, conf)) or conf < self.conf_threshold:
                        continue
                    h, w = frame.shape[:2]
                    x1, x2 = max(0, x1), min(w - 1, x2)
                    y1, y2 = max(0, y1), min(h - 1, y2)
                    if x2 <= x1 or y2 <= y1:
                        continue
                    detections.append({
                        "box": [int(x1), int(y1), int(x2), int(y2)],
                        "confidence": conf,
                        "class_id": cls_id,
                        "label": "cell phone",
                    })

            # Dampen small movements when fresh boxes match one-to-one.
            if len(detections) == len(self.last_detections) == 1:
                old, new = self.last_detections[0]["box"], detections[0]["box"]
                overlap = max(0, min(old[2], new[2]) - max(old[0], new[0])) * max(0, min(old[3], new[3]) - max(old[1], new[1]))
                union = (old[2] - old[0]) * (old[3] - old[1]) + (new[2] - new[0]) * (new[3] - new[1]) - overlap
                if union > 0 and overlap / union >= .5:
                    detections[0]["box"] = [round(.25 * prior + .75 * current) for prior, current in zip(old, new)]
            self.last_inference_ok = True
            self.last_result_time = now
            self.last_detections = detections
            return detections
        except Exception as e:
            print(f"[PhoneDetector] Inference exception: {e}")
            self.last_inference_ok = False
            self.last_detections = []
            self.last_result_time = None
            return []

    def reset(self):
        self.frame_counter = 0
        self.last_result_time = None
        self.last_detections = []
        self.last_inference_ok = False

    def draw_detections(self, frame: np.ndarray, detections: List[Dict[str, Any]]) -> np.ndarray:
        """Draw bounding boxes and warning labels for detected mobile phones."""
        for det in detections:
            x1, y1, x2, y2 = det["box"]
            conf = det["confidence"]
            label = f"PHONE: {conf * 100:.0f}%"

            # Draw alert bounding box
            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 0, 255), 2)

            # Label badge
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            cv2.rectangle(frame, (x1, y1 - 22), (x1 + tw + 8, y1), (0, 0, 255), -1)
            cv2.putText(
                frame,
                label,
                (x1 + 4, y1 - 6),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )

        return frame
