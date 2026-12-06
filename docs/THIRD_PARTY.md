# Third-party attribution

DriveSense AI installs its dependencies from the Python and npm lockfiles. Their source repositories and distributed packages carry their respective license and notice files. This repository does not assign a license to the project itself.

| Component | Source and terms |
| --- | --- |
| MediaPipe Face Landmarker | [Google AI Edge documentation and model information](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) and [MediaPipe source license](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). The setup fetches the provider's v1 float16 task bundle. |
| YOLOv8n | [Ultralytics YOLOv8 documentation](https://docs.ultralytics.com/models/yolov8/) and [Ultralytics licensing](https://www.ultralytics.com/license). Ultralytics offers AGPL-3.0 and Enterprise terms. The setup fetches the provider's v8.3.0 release asset. |
| OpenCV, FastAPI, PyTorch | [OpenCV license](https://opencv.org/license/), [FastAPI license](https://github.com/fastapi/fastapi/blob/master/LICENSE), and [PyTorch license](https://github.com/pytorch/pytorch/blob/main/LICENSE). |
| React, Vite, Tailwind CSS, React Router, Recharts, Lucide and Motion | Refer to the installed package notices and source links recorded by the dependency manifests. Icons in the cockpit come from the Lucide React package. |
| SQLite | [SQLite copyright and public-domain notice](https://sqlite.org/copyright.html). |

`setup_models.py` downloads these files directly from the providers and verifies SHA-256. The MediaPipe bundle is 3,758,596 bytes and the YOLOv8n weight file is 6,549,796 bytes. The local workspace had byte-identical root and runtime copies of both models. Both sets of local weights are excluded from Git.

Model delivery through original providers separates the dependencies from repository contents. Review the terms for distributing the integrated application or granting others access. Confirm application and visual-asset rights before making the repository public. Documentation screenshots show application UI with isolated fixture data and synthetic camera output.

## Browser assets

The public frontend includes the version-matched `@mediapipe/tasks-vision` 1.3.0 WASM runtime and its [Apache license](../frontend/public/licenses/mediapipe/LICENSE) and [provider notice](../frontend/public/licenses/mediapipe/NOTICE). Browser models are fetched from Google at their versioned asset URLs, consistent with the [Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) and [Object Detector](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector) setup guides. The legacy Python YOLO files are excluded from deployment.
