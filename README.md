# DriveSense AI

**Real-time driver drowsiness and distraction monitoring with an interactive EV safety simulator.**

DriveSense AI explores what an ordinary webcam can observe about sustained eye closure, mouth opening, head orientation and visible phones. The local cockpit shows the observations as they arrive, records alert episodes in SQLite, and lets students demonstrate how a virtual vehicle could respond. It is an engineering prototype. All vehicle-side responses and CAN messages are software simulations.

[Architecture](docs/ARCHITECTURE.md) · [Windows setup](#windows-setup) · [Demonstration guide](docs/DEMO_GUIDE.md) · [Test report](docs/TEST_REPORT.md)

## Application tour

| Page | What it shows |
| --- | --- |
| `/` Landing | Project introduction and detection pipeline |
| `/dashboard` Overview | Stored session totals, trend charts, recent activity and component health |
| `/monitor` Live Monitoring | MJPEG video, optional overlays, risk cues, time-series signals and session controls |
| `/analytics` Analytics | Historical activity, warning distributions, UTC date filters and session comparisons |
| `/simulator` EV Safety Simulator | Manual and live telemetry modes, virtual instruments, warnings and simulated CAN |
| `/history` Event History | Searchable sessions and alerts, record details and filtered CSV exports |
| `/evaluation` Testing and Evaluation | Offline video replay and timestamped metrics for supplied interval annotations |
| `/settings` Settings | Thresholds, neutral calibration, overlays and performance presets |

## How it works

```mermaid
flowchart LR
    Camera[OpenCV webcam] --> Frames[Latest-frame buffer]
    Frames --> Face[MediaPipe landmarks]
    Frames --> Phone[YOLOv8n phone worker]
    Face --> Metrics[EAR, MAR and solvePnP head pose]
    Metrics --> State[Timed risk assessment]
    Phone --> State
    State --> EV[Software EV simulation]
    State --> DB[(SQLite sessions and alerts)]
    Frames --> JPEG[MJPEG video]
    State --> WS[WebSocket telemetry]
    EV --> WS
    DB --> REST[FastAPI REST endpoints]
    JPEG --> Browser[React cockpit]
    WS --> Browser
    REST --> Browser
```

- **Eyes and mouth.** Eye aspect ratio (EAR) is measured on both eyes. Mouth aspect ratio (MAR) tracks how long the mouth stays open, which can suggest yawning. Rolling PERCLOS shows the percentage of valid observed eye time classified as closed when coverage is sufficient.
- **Head orientation and phones.** OpenCV solvePnP estimates yaw, pitch and roll from facial landmarks. YOLOv8n checks for visible cell phones on a separate worker. A result has an expiry time and visible presence remains distinct from actual use.
- **Risk assessment.** Smoothing, hysteresis and elapsed-time thresholds reduce sensitivity to brief changes. The system can show overlapping cues. Missing observations are labelled unavailable. The analytics score is an alert-based heuristic and recorded session time can include unobserved periods.
- **Communication.** FastAPI delivers shared JPEGs over MJPEG and sends compact readings over WebSocket. REST endpoints expose settings, history, analytics and replay jobs. SQLite stores sessions and completed alert episodes.

Frontend uses React, TypeScript, Vite, Tailwind CSS, React Router, Recharts and Lucide. Backend uses Python, FastAPI, OpenCV, MediaPipe Tasks, Ultralytics YOLOv8n and SQLite. The [detection notes](docs/DETECTION_APPROACH.md) document the thresholds and state transitions.

## Windows setup

Use Windows x64, **Python 3.11**, **Node.js 22.12 or later** and npm. Development and verification used Node.js 24. A camera is optional for synthetic preview and required for live observation. Chrome is required for the browser regression harness.

From the project root in PowerShell:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-windows.lock.txt
.\.venv\Scripts\python.exe -m pip check
Push-Location frontend
npm.cmd ci
Pop-Location
.\.venv\Scripts\python.exe setup_models.py
.\.venv\Scripts\python.exe run_system.py
```

The model setup fetches the original provider assets into `backend/models_assets/` and verifies their hashes. Model binaries are excluded from Git. Read the [asset sources and terms](docs/THIRD_PARTY.md) before redistribution. SQLite and local settings are created on startup as needed.

- Application: `http://127.0.0.1:5173/`
- API documentation: `http://127.0.0.1:8000/docs`
- MJPEG stream: `http://127.0.0.1:8000/video_feed`

Press **Ctrl+C** in the launcher terminal to stop its processes. For alternate ports, add `--backend-port 18109 --frontend-port 15179`. For a synthetic preview, set `$env:DRIVESENSE_SYNTHETIC = '1'` before launch. Set `DRIVESENSE_DB_PATH` and `DRIVESENSE_SETTINGS_PATH` to disposable paths when testing.

### Run the services separately

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 5
```

```powershell
Set-Location frontend
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

### Verify the installation

```powershell
.\.venv\Scripts\python.exe -B -m unittest backend.vision.test_pipeline_unit backend.tests.test_api backend.tests.test_monitoring backend.tests.test_dashboard backend.tests.test_history backend.tests.test_evaluation_settings backend.tests.test_reliability
.\.venv\Scripts\python.exe -B -m backend.tests.browser_phase7
Push-Location frontend
npm.cmd exec -- tsc --noEmit
npm.cmd run build
node --test tests/simulation.test.mjs
Pop-Location
```

The browser harness runs with synthetic capture and temporary SQLite on ports 18107 and 15177. Set `DRIVESENSE_CHROME_PATH` if Chrome is installed elsewhere.

## Project layout

```text
backend/
  main.py                  FastAPI application and transport
  streamer.py              Camera, inference and JPEG orchestration
  db/                      SQLite operations
  vision/                  Landmark metrics, phone detection and risk rules
  telemetry/               EV simulation
  tests/                   API, integration and browser regressions
frontend/
  src/pages/               Eight routed React pages
  src/components/          Shared cockpit and design components
  src/hooks/               Resource and telemetry hooks
  src/services/            Typed API bindings
docs/                      Architecture, benchmarks and demonstration guide
setup_models.py             Provider downloads with SHA-256 verification
run_system.py               Local Windows development launcher
```

## Performance and limitations

On an AMD Ryzen 5 7535U, the Phase 7 controlled 30-second run delivered **23.0 MJPEG FPS** and **10.3 WebSocket messages per second**. The earlier matched six-second optimization comparison improved MJPEG delivery from 7.3 to 20.4 FPS with increased CPU load. These tests exercised model calls and transport using a controlled source. They do not establish physical webcam throughput, driver detection accuracy or automotive safety performance. [Methodology and results](docs/PERFORMANCE_BENCHMARKS.md)

The next steps are a stationary rehearsal on the presentation machine, held-out labelled evaluation and longer thermal tests. A public deployment would need authentication, data retention controls and a separate licensing and security review. See the [known limitations](docs/KNOWN_LIMITATIONS.md).

## Attribution

DriveSense AI uses work from the OpenCV, Google MediaPipe, Ultralytics, FastAPI, React and related open-source communities. The application also references the [RVCE Centre of Excellence in e-Mobility](https://rvce.edu.in/sites/default/files/COE%20IN%20E-MOBILITY.pdf) in its project introduction. See [third-party notices](docs/THIRD_PARTY.md) for provider links and licensing information. No project-wide open-source license has been assigned.



## Screenshots

Screenshots were captured from the running application. Camera imagery is synthetic and historical values come from an isolated fixture database.

![DriveSense AI landing page](docs/assets/screenshots/landing.png)

![Overview dashboard with demonstration data](docs/assets/screenshots/overview.png)

<details>
<summary>View the rest of the application</summary>

| Live Monitoring | Analytics |
| --- | --- |
| ![Live monitoring with synthetic preview](docs/assets/screenshots/live-monitoring.png) | ![Analytics with test records](docs/assets/screenshots/analytics.png) |

| Event History | EV Safety Simulator |
| --- | --- |
| ![History with fixture sessions](docs/assets/screenshots/event-history.png) | ![Simulated vehicle controls](docs/assets/screenshots/simulator.png) |

| Testing and Evaluation | Settings |
| --- | --- |
| ![Offline replay of a synthetic clip](docs/assets/screenshots/evaluation.png) | ![Settings and calibration controls](docs/assets/screenshots/settings.png) |

</details>

## Browser AI and Local Python modes

[Open DriveSense AI](https://drive-sense-ai.vercel.app/) · [GitHub repository](https://github.com/pop1-24/DriveSense-AI)

Use **Live Monitoring → Start Session** to enable the browser's camera. MediaPipe Face Landmarker and EfficientDet-Lite0 run on device in Browser AI Mode. The dashboard, analytics, history and CSV use this browser's stored sessions. The EV simulator retains both manual scenarios and a live browser input. The browser evaluation page explains labelled replay, which runs in Local Python Mode.

The Windows launcher still starts the Python backend and local frontend by default. It supplies OpenCV, YOLOv8, SQLite and video replay. Set `VITE_APP_MODE=browser` when building or starting only the frontend to switch modes. See the [browser architecture](docs/BROWSER_AI_ARCHITECTURE.md) and [deployment configuration](docs/DEPLOYMENT.md).
