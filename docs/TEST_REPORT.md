# Phase 7 verification report

Verified on Windows x64 with Python 3.11, Node.js 24, Vite 6.4.6 and React Router 7.18.7. Backend and browser suites use temporary SQLite databases and controlled observations. This report records software verification.

## Automated results

| Check | Result |
| --- | --- |
| Python suites | 39 passed. Covers API and WebSocket, signal continuity and smoothing, calibration, missing camera or model, session lifecycle, SQLite aggregation/history, uploads and offline metrics. |
| Simulator unit tests | 2 passed. Covers software ignition, warnings, critical response and live input validity. |
| TypeScript | Passed including unused symbol and parameter checks. |
| Production bundle | Passed with Vite 6.4.6. |
| Dependency checks | npm audit went from six known findings to zero. pip check found no broken requirements. pip-audit found no known advisories in the Windows lock on the audit date. |
| Launcher | Refused an already occupied port. An isolated startup and interrupt released its two ports and finalized the temporary session. |
| SQLite copy | Integrity check returned ok. Foreign-key check, duplicate event signature check and negative event duration check returned no findings. The copy contained 13 sessions and 30 events. Two legacy open records were preserved. |
| Production data and models | All three SHA-256 hashes matched before and after testing. |

## Browser coverage

The final headless Chrome run passed, including dashboard recovery after a backend restart and shutdown without waiting for the MJPEG timeout after navigation. Intentional socket closure and backend downtime produced Vite proxy logs. Earlier runs exposed the request and settings issues below, and the final rerun passed. The harness renders all eight routes at 390, 768, 1024, 1366 and 1920 px. It checks landing imagery and dashboard navigation, MJPEG decoding and WebSocket reconnect, two clients sharing a session, ending a session and closing the debrief by keyboard, analytics and history fixtures, simulator modes, replay report export and settings persistence. See [the demonstration guide](DEMO_GUIDE.md) for the physical acceptance checks.

## Confirmed issues fixed

- The old launcher bound the API to all interfaces and relied on a fixed startup delay. The new launcher uses loopback, explicit port checks, health readiness and owned-child shutdown.
- The session debrief assigned letter grades and interpreted the score as actual attentiveness. The native dialog now describes the stored heuristic and recorded session time, has an accessible close label and accepts Escape.
- The origin policy previously accepted any site and the API did not check the Host header. The local allowlists cover HTTP and telemetry sockets.
- A failed Face Landmarker constructor prevented startup. The application can now run with unavailable face observations and verified model status.
- Upload writes previously ran in the async request handler and replay shutdown did not signal the decoder. Writes use a thread pool and shutdown cancels active jobs and joins the decoder with a bounded wait.
- Dependency updates address the npm audit findings. No change to the backend model assets or Python runtime lock was required.

- In browser testing, leaving Live Monitoring could leave an upstream MJPEG response open and delay backend shutdown. The camera element now releases its request when it is removed, and the Vite proxy closes an upstream response when its browser connection closes.

- Saving settings could overwrite a new preset selected while the previous save was still in flight. Settings inputs and calibration apply controls are disabled during the request.

## Reproduce

```powershell
.\.venv\Scripts\python.exe -B -m unittest backend.vision.test_pipeline_unit backend.tests.test_api backend.tests.test_monitoring backend.tests.test_dashboard backend.tests.test_history backend.tests.test_evaluation_settings backend.tests.test_reliability
.\.venv\Scripts\python.exe -B -m backend.tests.browser_phase7
```

```powershell
Set-Location frontend
node node_modules/typescript/bin/tsc --noEmit --noUnusedLocals --noUnusedParameters
npm.cmd run build
node --test tests/simulation.test.mjs
npm.cmd audit
```

The browser test requires Chrome, defaulting to the system installation on Windows. Set `DRIVESENSE_CHROME_PATH` to override it. It starts its own test services on 18107 and 15177.

## Pending or skipped

- Stationary physical webcam, camera unplug/reconnect, audible playback, fullscreen with the demonstration hardware, and extended thermal testing.
- Accuracy, recall, false alarms and event timing on genuine labelled footage. Controlled replay checks use software fixtures.
- Long-duration slow-client and evaluation contention testing under sustained real camera load. See [known limitations](KNOWN_LIMITATIONS.md).
