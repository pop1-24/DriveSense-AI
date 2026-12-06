# DriveSense AI implementation plan

Boxes track completed deliverables. Acceptance checks describe what must be verified before closing a phase.

| Phase | Tasks and deliverables | Testing and acceptance |
|---|---|---|
| 1. Project foundation and documentation | Project guide, functional specification, architecture, plan, ignore rules, and Windows runbook. Preserve source and existing data. | Check every requested file, all eight page requirements, and cross-links. Record which runtime checks were performed and which still need verification. |
| 2. Reproducible baseline and monitoring reliability | Establish a clean Windows environment, verify bundled model loading, pin working dependencies, inject a test database and fake frame source, and measure baseline throughput. Fix session finalization, missing/stale signals, phone scheduling, and overlay independence. | Run Windows build and smoke checks. Verify import and tests leave the project database untouched. Replay face loss, camera recovery, and session end during an alert. |
| 3. Frontend shell and live views | Add React Router, responsive navigation, Landing Page, Overview Dashboard, Live Monitoring, and Settings. Reuse existing cockpit components. | Exercise direct routes, sidebar keyboard use and mobile layout, invalid settings, connection loss, data freshness, and visible/audio alerts using deterministic input. |
| 4. History, analytics, and simulation | Deliver Analytics, Event History, and EV Safety Simulator. Add any required SQLite migration, filtering, persistent summaries, and repeatable simulator scenarios. | Compare tables and charts with seeded database rows. Verify legacy history survives migration, demo data is identified, and identical scenario inputs yield identical timelines. |
| 5. Testing and evaluation | Deliver the Testing and Evaluation page, labeled replay, metrics, and result storage. Run camera, browser, and performance checks. | On held-out recordings report event precision and recall, false alerts per hour, detection delay, source, settings, and model version. Measure processed FPS and video latency on the target Windows machine. |

## Progress

- [x] Phase 1 documentation and ignore rules.
- [x] Windows x64 dependency install, dependency lock, real model smoke checks, and frontend build.
- [x] Automated camera lifecycle, detection status, event, session, REST, and WebSocket regression tests.
- [x] Local Vite and Uvicorn smoke run connected through headless Chrome with synthetic preview.
- [x] Physical webcam read, real worker frame delivery, and camera reopen after shutdown.
- [ ] Stationary human-in-frame detection and alert playback checks.
- [ ] Full live-inference throughput and end-to-end latency measurements on representative footage.
- [x] Phase 3 routed application shell, landing page, live cockpit, and calibration entry point.
- [x] Phase 4A overview dashboard, SQLite aggregates, status checks, and isolated verification.
- [x] Phase 4B live monitoring cockpit, telemetry instrumentation, and isolated verification.
- [x] Phase 4C analytics, searchable history, session and event details, filtered CSV and verification.
- [x] Phase 4D manual and live virtual EV simulator, demonstration log and verification.
- [x] Phase 4E offline replay, annotation evaluation, settings, neutral calibration and verification.
- [ ] Evaluate labeled driver recordings and manually verify webcam and audio behavior on target hardware.

## Verified Windows baseline

The Phase 2 host used 64-bit Python 3.11.9, Node.js 24.15.0, and npm 11.12.1. The Windows lock records FastAPI 0.165.2, Uvicorn 0.55.0, WebSockets 17.4, OpenCV wheels 5.1.0.95, MediaPipe 1.3.0, Ultralytics 8.4.228, PyTorch 2.15.0, and their exact dependencies and test client. The frontend used the existing npm lockfile with Vite 5.4.21. The bundled Face Landmarker and YOLOv8n models loaded and processed a blank frame on CPU. The blank frame returned no face or phone.

- `pip check` reported no broken requirements. Both OpenCV wheel packages appear in this lock because the current MediaPipe and Ultralytics dependency metadata requires them. They share the `cv2` namespace. The matching versions loaded and ran on this host. If the combination changes, recheck imports, camera capture, and both models.
- The 20 Python tests passed. API tests start the lifespan with a fake detector and temporary SQLite file. Other regressions cover pose geometry, failed and stale detections, camera disposal, phone scheduling, and retries after failed session finalization. No test opens the production database for writing.
- Real Uvicorn served health, API docs, settings reads, session start/end/summary, simulated EV reset, WebSocket JSON, and MJPEG video with a temporary database. Vite started and headless Chrome rendered the cockpit, synthetic status, unavailable biometrics, and a 640-pixel-wide MJPEG image. Clicking the synthetic toggle switched the running worker back to the webcam.
- Webcam index 0 opened, delivered frames to the worker, and reopened after shutdown. The sample contained no detected face. Relative to the WebSocket sample, synthetic preview delivered about 22 FPS and the eight-frame no-face webcam sample about 3.4 FPS. These short checks did not exercise continuous phone inference with a tracked face or measure end-to-end latency.
- The production SQLite file remained byte-for-byte unchanged. Its read-only integrity check was `ok`, with 9 sessions, 30 events, no foreign-key violations, and no exact duplicate event groups. Both canonical model files retained their original hashes.
- MediaPipe emitted a LiteRT engine registration diagnostic before successful inference. Starlette emitted an HTTPX test-client deprecation warning. Vite completed the build with a bundle-size warning. These diagnostics did not prevent the checks above.

## Phase 3 frontend foundation

- The public landing page is at `/`. The workspace routes are `/dashboard`, `/monitor`, `/analytics`, `/simulator`, `/history`, `/evaluation`, and `/settings`.
- React Router owns navigation and direct links. The workspace shell shares a real FastAPI health check. Live Monitoring opens the existing MJPEG, WebSocket, calibration, EV reset, and session interfaces through the Vite proxy. The public landing page does not open a camera connection.
- Tailwind tokens define the requested palette and Inter and JetBrains Mono styles. Local reusable components use native buttons, inputs, tables, and dialogs. Motion is limited to short route transitions and respects reduced-motion preferences. Lucide and Recharts remain in use. Live Monitoring is lazy-loaded so the landing page avoids loading its chart bundle.
- Analytics, session browsing, standalone EV scenarios, replay evaluation, camera selection, and calibration profile persistence remain planned. The existing calibration form is usable from both Settings and Live Monitoring. All vehicle behavior is simulated.
- Verification on Windows used `npm.cmd exec -- tsc --noEmit`, `npm.cmd run build`, and isolated headless Chrome sessions against Uvicorn with synthetic input and a temporary database. Desktop checks exercised all eight routes, sidebar collapse, active links, live video and telemetry, overlay controls, session debrief and restart, and calibration load and save. At 390 px all eight routes fit without horizontal overflow. The mobile drawer opened with Enter, closed with Escape and on selection, and the monitor streamed video. The workspace showed the backend offline after FastAPI stopped. No uncaught browser exceptions occurred. Vite logged proxy disconnect errors during route reloads and the expected connection refusal during shutdown. Human-in-frame detection and audible alert playback remain manual checks.
- Development and Vite preview proxy `/health`, `/api`, `/ws`, and `/video_feed` to port 8000 by default. Use `DRIVESENSE_BACKEND_URL` to point the local proxy at another backend. A static production host needs an SPA fallback and equivalent routing, or a compatible `VITE_API_URL` configured at build time.

### Landing artwork

The built-in image generator produced the artwork saved as `frontend/public/images/drivesense-hero.webp`. The saved WebP is a compressed copy for the web.

> Use case ads-marketing. Wide 3:2 editorial photograph for DriveSense AI automotive website hero. Photorealistic premium unbranded graphite electric sports sedan, low front three-quarter view, pointing slightly left, filling the right two-thirds of the frame. A minimalist covered concrete automotive test facility at blue hour, horizontal architectural strip lights, dark midnight navy and cool steel tones, subtle restrained ice-blue LED headlamps reflecting on a slightly damp floor. Camera low, 35mm lens, crisp confident product photography, naturally dark left third for website typography overlay. Vehicle fully readable and substantial on the right, sophisticated realistic materials. No people, no logos, no letters, no HUD or overlays, no neon effects or watermark.


## Phase 4A overview dashboard

The Overview reads existing session and event records through `GET /api/dashboard/overview?range=today|7d|30d|all`. It groups by hour for Today, by day for Last 7 and Last 30 Days, and by month for All Time. Filters use UTC including the current day. Sessions are selected by start time and alert events by their own timestamps. The total session time sums the full elapsed duration of selected finalized sessions. The schema does not record verified live tracking duration or historical source, so the dashboard displays those as unavailable and unknown, respectively. There are no seeded values in the application.

Drowsiness and distraction warning counts use the same category precedence as session finalization. Critical alerts are counted separately. The stored heuristic starts at 100 per completed session and subtracts 5 per drowsiness warning, 4 per distraction warning, 15 per critical alert, and 2 points per second beyond two seconds of the longest alert. Scores are bounded to 0–100. The dashboard displays an unweighted mean of the stored scores for qualifying completed sessions and a trend by session start. This heuristic describes logged alerts and is not a validated driver safety or tracking coverage measure.

`GET /api/dashboard/status` checks readable SQLite tables and reports the existing worker's session state, latest camera observation, and model load state. The shell still determines backend connectivity from the existing health endpoint. The Overview does not subscribe to the WebSocket or request camera frames. Live Monitoring retains the stream and session controls. Starting FastAPI still starts its existing worker.

Verified on Windows using `npm.cmd exec -- tsc --noEmit`, `npm.cmd run build`, and 23 Python tests. Headless Chrome used the spare ports 18104 and 15174 with a temporary SQLite database. Checks covered empty and populated dashboards, date ranges, chart rendering, desktop/tablet/mobile layouts, database failure and retry, an offline backend, all eight routes, real MJPEG and WebSocket with a synthetic preview, and session completion. The real database hash matched before and after testing. Live webcam and audible alert checks remain manual. Standalone history, simulator scenarios, and replay evaluation remain open.


## Phase 4B live monitoring cockpit

Live Monitoring uses the existing WebSocket for measurements and a separate MJPEG stream for annotated frames. The page adds fullscreen, overlay controls, camera and model statuses, telemetry cards, head orientation, a rule-based risk gauge, 30/60/120-second charts, a live alert timeline, and opt-in audio with a test tone. All EV outputs remain simulations. The browser cockpit presents alerts and configured thresholds beside the landmark, pose, and phone overlays. The standalone OpenCV harness keeps its own HUD.

The WebSocket now includes `phone_confidence`, `phone_visible_duration`, `risk_cues`, `active_alert`, `thresholds`, `modules`, `performance`, `frame_sequence`, and `session_started_at`. Box confidence is reported only when a visible-phone box exists. Confidence is about a detector box, not evidence that the driver is using a phone. The existing state machine retains its thresholds, priority, and recovery rules. Simultaneous cues are displayed together. The chart maps clear, warning, and critical to ordinal bands and leaves unmeasured values blank. This is an alert severity display, not a probability or a safety score.

The browser samples approximately five times a second and bounds the chart to 120 seconds and at most 605 points. The server keeps only its latest encoded frame and sends each sequence once per MJPEG client. A bounded session read at `GET /api/session/{id}/summary?event_limit=30` returns the most recent logged events and a total event count. An open alert comes from telemetry. `POST /api/session/start?resume_only=true` reuses an active session, and ending a session still finalizes it transactionally. Leaving the route closes browser connections and audio. It does not end the backend recording session or start another camera worker. Ending a session stops recording while allowing preview. Selecting synthetic preview releases the webcam handle.

### Performance observations

| Check | Observation |
|---|---|
| Already-running backend, physical webcam without a detected face, five-second passive sample | 12.0 distinct WebSocket frame timestamps/s and 21.2 MJPEG parts/s. The old stream could repeat frames, so these are different measurements. This sample differs from the earlier 3.4 distinct-frame sample. |
| New isolated synthetic stream | About 28.2 JPEG outputs/s, 19.4 MJPEG parts/s received by the test client, and 21.1 distinct WebSocket frames/s. Mean worker processing was 1.2 ms after input acquisition. Preview does not exercise camera capture or inference. |
| New controlled feed with a timed camera stub and mocked facial signals, real YOLO inference | About 15.8 capture and JPEG outputs/s, 12.7 MJPEG parts/s delivered, 15.9 distinct WebSocket frames/s, and 3.9 YOLO calls/s. Mean post-acquisition processing was 15.9 ms, with 46.8 ms in the timed fixture's camera read. |
| Separate warmed-model blank-frame benchmark, 15 calls per stage | Median face inference 3.5 ms, YOLO inference 34.8 ms, and JPEG encoding 1.1 ms. |

YOLO was the slowest measured inference stage on the blank input. The live pipeline still schedules it every fourth eligible frame. Camera acquisition, inference, JPEG output, and delivery have separate measurements. The scenarios use different inputs and do not establish a physical-camera speedup or end-to-end display latency.

TypeScript and the production build passed. The 25-test backend suite covered session reuse and finalization, bounded history, confidence, cue and threshold payloads, physical-camera substitutes, no-face and unavailable-camera states, and the Phase 4A endpoints. Headless Chrome passed fullscreen, opt-in audio controls, camera and missing-face states, the controlled combined warning, all four charts, active and saved alerts, finalization, reconnect, desktop and mobile layouts, and all eight routes on spare ports 18105 and 15175 using a temporary database. The real database hash and the processes on ports 8000 and 5173 were unchanged. The backend restart test required cancellation of one open MJPEG request at the graceful shutdown timeout. The cockpit reconnected afterward. A physical in-frame check and audible alert check remain manual. Use a bounded graceful shutdown when stopping a backend with active MJPEG clients, for example `--timeout-graceful-shutdown 5`.


## Phases 4C–4E implementation contracts

### Historical analytics and history

Analytics and history use read-only SQLite connections. Session buckets use session start time. Alert buckets use event start time. Today and the 7/30-day presets include the current UTC day, capped at the current instant. A custom end date includes the full UTC day when it is in the past. The API uses inclusive lower and exclusive upper boundaries. Longer analytics ranges use monthly buckets. Recorded duration sums elapsed time for finalized sessions that started in the range. It does not estimate tracking time. The schema contains no historical state-duration samples or input provenance. Driver-state time distribution is unavailable. Mean and longest event duration come from saved event intervals. Scores are the existing stored heuristics, and comparison offers the latest 50 matching records and up to four explicitly selected finalized sessions.

History supports independent session and alert tables, literal case-insensitive search, exact session IDs, alert type and severity, sorting, and pagination. CSV uses the same filters and sort with a 10,000-row limit. UTC timestamps are ISO strings, fields are CSV-escaped, and formula-like text receives a leading apostrophe. Historical labels and scores are never rewritten.

### Virtual simulation policy

Manual mode is local to the browser. Ignition off leaves the demo parked. An attentive input requests the selected cruise speed. Warnings request eight km/h below the target, floored at zero. A critical demo input requests virtual slowdown to zero and hazards. A missing input issues no speed request. The display moves toward the request at 4 km/h/s under acceleration, 2 km/h/s under advisory slowdown, or 6.5 km/h/s under critical slowdown. Virtual range uses 4.2 km per percentage point. Live mode consumes the existing telemetry connection only on the simulator route while selected, rejects inactive, unavailable, synthetic, or stale driver input, and displays the backend's existing software-simulated vehicle telemetry. Multiple verified live cues can escalate the warning. The bounded log records policy transitions under internal demonstration identifier `0xD501` with no network or CAN transmission. This policy is educational and has no real-world safety validation.

### Offline evaluation and calibration

The replay server accepts one job at a time and streams the declared raw video into a private temporary directory. It opens that file only, owns separate detector instances, and does not use the webcam or monitoring SQLite. Default bounds are 50 MiB, 120 seconds, and 3,600 decoded frames. `DRIVESENSE_EVALUATION_MB` and `DRIVESENSE_EVALUATION_FRAMES` configure size and frame ceilings. Only the latest eight job records stay in server memory. Temporary files are cleaned up on completion, ordinary failure, and cooperative cancellation. Evaluation may compete with live inference for machine resources.

Annotation CSVs use `start_sec,end_sec,label`. Time is measured in seconds from the beginning of the clip, with inclusive start and exclusive end. Replay timestamps are estimated from decoded frame index and nominal FPS. Prefer constant-rate clips for precise alignment. Valid labels are `normal`, `eye_closure`, `mouth_opening`, `head_deviation`, and `phone_presence`. Unsafe labels can overlap; normal cannot overlap unsafe labels. Unlabeled timestamps are excluded. At a labeled timestamp, omitted labels are negative. Scores use decoded samples at up to five per second. Unavailable signals are omitted from the affected binary confusion matrix. Exact-match accuracy uses only fully comparable labeled samples; micro scores pool eligible category decisions. Undefined denominators are displayed as unavailable. Reports include counts, per-category confusion cells, signal samples, detected event timestamps, settings, and processing timings. Automated software tests do not establish model accuracy.

Detection and overlay settings persist atomically in a JSON sidecar next to the SQLite file, or at `DRIVESENSE_SETTINGS_PATH`. A failed save leaves running settings unchanged. Browser preferences and neutral references are local to the browser. Calibration collects at least 20 stable frontal samples over four seconds and saves medians as a reference. It does not alter thresholds automatically. Camera selection and resolution changes are unsupported by the existing startup path.


### Verification of 4C, 4D, and 4E

Phase 4C passed the TypeScript and production builds, five focused analytics and dashboard tests, and headless checks for empty and populated analytics, chart rendering, history details, search, pagination, filtered CSV download, and mobile layout. Phase 4D passed its build, two Node policy tests, and headless checks for ignition, critical manual mode, the virtual CAN log, fresh and stale live input, and mobile layout. Phase 4E passed the final TypeScript and production builds and browser checks for saved settings, rejected invalid values, reset, neutral reference capture/save/reset using controlled telemetry, an uploaded blank clip decoded by the real video path, report download, eight-route navigation, and desktop/mobile layouts. Phase 4A overview and Phase 4B video/telemetry smoke checks also passed.

The final backend suite ran 31 tests. It covers date filters, empty and populated databases, pagination and safe CSV, overlapping labels and undefined metrics, settings persistence and validation, invalid uploads, real offline decode, and cancellation of an active job with temporary-file removal. The final simulator policy suite ran two tests. All automated database activity used temporary databases. The existing SQLite file and bundled models were preserved. Browser tests used spare ports 18106 and 15176. These checks did not validate physical webcam calibration quality, audible playback on a user's hardware, or detection accuracy on labeled driver recordings.


## Windows runbook

Run these PowerShell commands from the project root. The existing `.venv` on this machine is ready. To reproduce it on another Windows x64 machine, use Python 3.11 and the existing Windows and npm lockfiles. Use a verified Python 3.11 executable instead of `py -3.11` if the Windows launcher is unavailable.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-windows.lock.txt
.\.venv\Scripts\python.exe -m pip check
Push-Location frontend
npm.cmd ci
Pop-Location
```

Keep `face_landmarker.task` and `yolov8n.pt` in `backend/models_assets/`. The webcam must be accessible from the shell running FastAPI. Close any app actively using the camera.

### Local launch

From the root in the first terminal:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 5
```

From the root in a second terminal:

```powershell
Set-Location frontend
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

Open the landing page at `http://localhost:5173`, then select Launch Dashboard or go directly to `http://localhost:5173/monitor`. Swagger is at `http://localhost:8000/docs` and the JPEG stream is at `http://localhost:8000/video_feed`. Use Ctrl+C in each terminal to shut down. The backend normally records a new session in `backend/dms_sessions.db`. For an isolated smoke run, set an alternate database path and optionally start in synthetic mode before launching Uvicorn in that terminal.

```powershell
$env:DRIVESENSE_DB_PATH = Join-Path ([IO.Path]::GetTempPath()) ("drivesense-" + [guid]::NewGuid() + ".db")
$env:DRIVESENSE_SYNTHETIC = '1'
```

The synthetic preview is labeled and has no live detection results. Disable the synthetic toggle in the cockpit or use a fresh terminal without `DRIVESENSE_SYNTHETIC` to check the webcam. The root `run_system.py` shortcut still uses its existing network-binding defaults. Use the loopback commands above for local testing.

### Automated and manual checks

```powershell
.\.venv\Scripts\python.exe -m unittest -v backend.vision.test_pipeline_unit backend.tests.test_api backend.tests.test_monitoring backend.tests.test_dashboard backend.tests.test_history backend.tests.test_evaluation_settings
Push-Location frontend
npm.cmd run build
Pop-Location
```

For an interactive OpenCV preview, run `.\.venv\Scripts\python.exe -m backend.test_vision --camera 0` from the root. It also accepts `--video "C:\path\to\clip.mp4"` and `--synthetic`. Stop any other camera consumer first. Press Q or Escape to close the preview.

For manual acceptance, sit in front of the camera while stationary. Verify a centered, visible face yields plausible EAR, MAR, and neutral pose. Try a brief blink, sustained eye closure, a deliberate yawn, a head turn, and holding a visible phone. Toggle the YOLO overlay off and confirm the phone detection still runs. Enable audio with a browser interaction and check alert playback. Leave the frame and confirm monitoring becomes unavailable. End a session during an alert and compare its summary with its event list. Check that all EV responses remain on-screen simulations. Full vision accuracy and latency require labeled recordings and representative lighting.


## Combined Phase 5 and Phase 6 implementation

- [x] Audit capture, facial landmarks, EAR/MAR, solvePnP, phone scheduling, risk, calibration, replay, persistence and the eight routes. Record a baseline before editing.
- [x] Validate facial observations, add time-based smoothing and hysteresis, expire phone observations, apply neutral calibration explicitly, display rolling PERCLOS and retain overlapping risk cues. Close alert durations at the last observed sample.
- [x] Use one webcam owner and a single latest-frame slot. Move phone inference off the video decision path and bound it to one job at a time. Add configurable JPEG quality, video and telemetry limits and actual cockpit diagnostics.
- [x] Preserve simulation-only EV responses, transaction-based SQLite event logging, and the existing dashboard, history and replay APIs. Add non-destructive lookup indexes.
- [x] Measure the same six-second CPU fixture again and run a separate 30-second transport smoke test. See [performance benchmarks](PERFORMANCE_BENCHMARKS.md) for results and the CPU tradeoff.
- [x] Run 37 Python tests with isolated databases, two Node simulator tests, TypeScript checks, a Vite production build, and headless Chrome integration on alternate ports.
- [ ] Verify stationary human webcam conditions, physical camera unplug/recovery, audible alerts and an extended webcam session on the demonstration laptop.
- [ ] Run the original and optimized detector on the same held-out, labelled recordings. Event-level delay, duration error and false-alerts-per-valid-hour reporting remain pending.

The test runs left the original SQLite and model files byte-for-byte unchanged. The Windows runbook above remains the launch procedure. Use the Balanced preset initially. Existing production-port processes were left running. Phase 7 has not started.



## Phase 7 final verification

The implementation plan starts at Phase 1. In the Phase 7 review, Phase 0 referred to the original driver-monitoring source and model assets. Phase 1 documents and the Windows runbook are present. Phase 2 dependency and smoke checks were repeated. Phase 3 routing and responsiveness were verified in Chrome. Phase 4 dashboard, live monitoring, analytics, history, simulator, replay and settings were verified using isolated records or controlled inputs. Phases 5 and 6 have tested detection rules and CPU pipeline measurements. Their physical-camera and labelled-driver accuracy checks stay open.

- [x] Review runtime, landing, dashboard, live monitor, analytics, history, simulator, evaluation, settings and calibration paths.
- [x] Correct the session debrief and improve its keyboard behaviour, landing fallback, local origin and host defaults, launcher, model failure recovery and evaluation resource handling.
- [x] Pass the 39-test backend suite, simulator tests, TypeScript checks and production build.
- [x] Audit dependencies, address npm findings, and check a SQLite copy for integrity and relationship issues.
- [x] Document startup, stationary demonstration steps and known limitations.
- [ ] Perform physical webcam, audible alert, long-session thermal and held-out evaluation checks with the demonstration setup.

See the [test report](TEST_REPORT.md), [demonstration guide](DEMO_GUIDE.md) and [known limitations](KNOWN_LIMITATIONS.md). Phase 8 publication and public hosting were outside this implementation.



## Phase 8 repository preparation

- [x] Initialize local Git on main. The workspace did not have a prior Git history or remote.
- [x] Exclude runtime data, settings, model weights, private media, dependency directories and build artifacts.
- [x] Document project setup and link upstream model and licensing information.
- [x] Capture application screenshots using synthetic input and an isolated fixture database.
- [ ] Keep future public release gated on the owner's approval and a separate rights, privacy and deployment review.

## Phase 10 browser AI

- [x] Verify renamed GitHub account and existing Vercel project. Keep implementation on `browser-ai` for testing.
- [x] Implement explicit camera start, model loading and cleanup, EAR/MAR/pose, EfficientDet phone presence and elapsed-time state rules.
- [x] Integrate browser-local settings, calibration, records, reports, CSV, monitor and simulator. Explain replay availability in Browser AI mode.
- [x] Run model integration with controlled Chrome camera input and no Python connection. Run 39 Python tests and the local browser integration suite.
- [x] Push browser-ai, pass protected Vercel Preview verification, fast-forward main and pass production browser verification.
- [ ] Check a physical webcam, device switching, audio and labelled driver footage. Browser replay and hardware-level validation remain open.
