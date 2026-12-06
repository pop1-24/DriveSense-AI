# Browser AI architecture

The browser runtime and the Python runtime share the React navigation, driver-risk and telemetry components, chart scales, analytics and history pages, and EV simulation policies. A Vite build-time switch chooses the runtime. The local application continues to use FastAPI, MJPEG, WebSocket, YOLOv8 and SQLite. The browser build uses a local reporting adapter and never needs those services.

```mermaid
flowchart LR
    User[Explicit start] --> Camera[Browser camera API]
    Camera --> Face[MediaPipe Face Landmarker]
    Camera --> Phone[EfficientDet Lite0]
    Face --> Metrics[EAR, MAR and matrix angles]
    Metrics --> Engine[Timed driver state]
    Phone --> Engine
    Engine --> UI[Shared dashboard components]
    Engine --> Sim[Software EV responses]
    Engine --> Records[Browser session archive]
    Records --> Reports[Overview, analytics and history]
```

The browser requests video only after a Start Session action. It prefers a front camera or uses the selected device ID. Changing the camera or requested resolution takes effect at the next start. The runtime owns one stream, allowing in-app navigation to the simulator. The workspace shows Stop camera while that stream is active. Hiding the document or leaving it stops tracks and finalizes the session. Inference does not photograph, record, upload, or identify the driver.

MediaPipe Tasks Vision 1.3.0 uses its version-matched package WASM loader and CPU path. The browser downloads the v1 float16 Face Landmarker and the v1 INT8 EfficientDet-Lite0 directly from the original provider after Start Session. Models are loaded once per session and released at the end. Browser builds carry the SDK notices and WASM, while model weights remain with the provider. Google states that the SDK sends usage and performance metrics. The application links the provider notice where permission is requested.

The two eye contours are measured separately in image pixels, corrected for aspect ratio, with disagreement and geometry checks. MAR uses three inner-lip gaps normalized by mouth width. Head orientation derives from the canonical-to-observed MediaPipe matrix after removing scale. The preview uses the input orientation and does not mirror the sign. Pose is different from eye gaze. Multiple faces invalidate facial measurements. EfficientDet filters to the cell phone label, applies the configured confidence, and expires results after 600 ms. A visible phone alone cannot establish its use.

An elapsed-time engine smooths measurements, applies hysteresis, handles missing and stale frames, and separately tracks overlapping cues. Two sustained signals can escalate to combined critical risk. Episodes are closed with observed timestamps. PERCLOS is a 60-second ratio gated by 15 valid seconds and 70% coverage. See [detection rules](DETECTION_APPROACH.md) for baseline thresholds. A heuristic score is available after some fully valid measurements. It subtracts 5 per drowsiness alert, 4 per distraction alert, 15 per critical alert, and 2 per second of the longest alert beyond two seconds. The score cannot establish actual driving ability.

The browser archive stores finalized sessions and alert metadata only, with a versioned localStorage key and a 250-session retention limit. Browser settings use a separate key. Records stay in the current origin and browser profile. Clearing or moving browser storage removes access to the originals. CSV export uses local filters and protects spreadsheet cells. The browser score and elapsed time are not a medical or automotive safety assessment.

Face and phone work is scheduled at separately configured ceilings. One inference loop processes each fresh video image at most once. React publishes charts at a separately capped rate with a 605-point buffer. Current SDK calls are synchronous on the page thread. Measure on representative hardware before increasing rates. A future worker can use ImageBitmap transfer and a bounded latest-frame queue once the SDK worker loading and fallback paths are validated. The performance panel reports observed rates and the latest processing latency.

The local application retains offline video replay and labelled evaluation. Browser replay is a future addition. It could use a local video URL or WebCodecs with a separate model instance and cancellation, and keep the inputs on-device. A future optional Render-hosted FastAPI and PostgreSQL system could provide authenticated synchronization of consented session metadata and aggregate analytics. It would not need to receive raw camera images. No cloud inference or synchronized storage is active.
