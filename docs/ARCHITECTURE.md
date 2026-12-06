# DriveSense AI architecture

## Existing baseline

The root launcher starts `backend.main:app` and the Vite frontend. FastAPI currently owns a single `VisionStreamer` with OpenCV capture, MediaPipe and YOLOv8n detectors, a driver state machine, JPEG encoding, and an EV simulator. SQLite stores sessions and completed events. React renders the public landing page and the routed workspace. The existing cockpit is hosted at `/monitor`. See [Detection Approach](DETECTION_APPROACH.md) for the existing landmark calculations and default thresholds. The sections below describe the proposed upgrade.

## Target module boundaries

```mermaid
flowchart LR
    Capture["OpenCV capture or replay"] --> Vision["MediaPipe and YOLOv8n"]
    Vision --> Risk["Timed risk assessment"]
    Risk --> Monitor["Monitoring and session service"]
    Monitor --> Store[("SQLite")]
    Monitor --> Simulation["Software-only EV simulator"]
    Monitor --> Transport["FastAPI REST and WebSocket"]
    Simulation --> Transport
    Vision --> Video["Annotated MJPEG"]
    Transport --> UI["React routes and shared telemetry"]
    Video --> UI
    Risk --> Evaluation["Labeled replay evaluation"]
    Evaluation --> Store
```

- **Capture and vision.** Use one camera owner per local backend. Capture or replay yields frames with a source, sequence number, and timestamp. Extract one driver's face landmarks, compute EAR and MAR, estimate pose with `solvePnP`, and run phone inference on a bounded cadence. Expire old phone results. Keep overlays separate so drawing has no effect on input to risk assessment.
- **Risk assessment.** Accept measurement values and validity flags. Use a monotonic clock for smoothing, persistence, and recovery. Produce severity, contributing causes, freshness, and typed event transitions. Keep unavailable measurements distinct from neutral measurements.
- **Monitoring and persistence.** Apply session changes through one worker owner or an equivalent serialized service. Close open events and commit final aggregates together. Publish a bounded latest snapshot so a slow browser does not stall inference. Catch capture and model failures and expose them as status.
- **Simulation and evaluation.** A simulation receives risk or scripted signals and advances by an explicit time step. Replay uses the same risk rules with a controlled clock. Evaluation compares timed transitions against labels and stores its own runs.
- **Frontend.** React Router supplies the public landing route and shared application shell. Use the shared frontend endpoint helper and backend health hook. Live Monitoring owns the existing telemetry WebSocket, so the other pages do not subscribe to live packets. Reuse cockpit components. Recharts consumes time-based samples or persisted aggregates. Browser alert audio is gated by an explicit user action.

## Communication

| Boundary | Existing entry points | Proposed behavior |
|---|---|---|
| REST | `GET /`, `/api/session/current`, `/api/session/history`, `/api/session/{id}/summary`; `POST /api/session/start` and `/api/session/end` | Preserve established callers. Report worker, camera, and detector readiness. Make session completion idempotent and paginate history. |
| REST settings and simulation | `GET/POST /api/config`, `POST /api/toggles`, `POST /api/ev/reset` | Validate settings, retain them across sessions, and distinguish overlay controls from detector availability. Expand simulator controls without binding them to vehicle hardware. |
| Proposed REST reads and jobs | `GET /api/events`, `GET /api/analytics`, `POST /api/evaluation/runs`, `GET /api/evaluation/runs/{id}` | Apply documented filters and limits. Return structured validation errors. Give replay jobs a stable ID and status. |
| WebSocket | `/ws/telemetry` | Maintain compatibility while adding a contract version, message type, sequence, UTC timestamp, source, session ID, signal validity, and simulator state. Send a snapshot on connect. Use event IDs or history queries to reconcile missed transitions after reconnect. |
| Video | `GET /video_feed` | Keep MJPEG for the existing browser path. Use latest-frame encoding and a bounded send rate. Display unavailable and stale status through telemetry and the UI. |

Vite proxies REST, video, WebSocket, and health requests to FastAPI on loopback. A separate static deployment needs equivalent same-origin proxy routes or a configured `VITE_API_URL`. Bind local development to loopback where supported. If the app is ever served across a network, define authentication and explicit allowed origins before exposing camera or session data. Own models and worker lifetime explicitly so importing API modules can become safe for tests.

## Database

| Table | Design |
|---|---|
| `sessions` | Preserve ID, start and end times, elapsed duration, status, safety score, and counts. Add source, settings version or snapshot, and scoring version through migrations. |
| `events` | Preserve session foreign key, timestamp, type, duration, peak, description, and speed. Add severity, cause, and peak units where needed. Index by session and timestamp, and by frequently queried history filters. |
| `telemetry_samples` | Optional for historical signal charts. Store bounded, timestamped samples by session with source and validity. Use explicit retention. |
| `evaluation_runs` | Store dataset identifier, model and settings versions, status, metrics, and result metadata. Keep this data distinct from live session aggregates. |

Enable SQLite foreign keys on new connections in the upgraded repository. Use transactions for session finalization and migrations. Preserve existing records and distinguish legacy rows with unknown metadata from verified live data.

## Proposed folder structure

Add these boundaries incrementally when their phase begins. Current entry points remain usable during the upgrade.

```text
backend/
  main.py                  FastAPI composition and lifespan
  api/                     Route modules and request/response schemas
  monitoring/              Frame sources and session service
  vision/                  Existing geometry, detectors, and risk rules
  db/                      Existing SQLite access and future migrations
  telemetry/               Existing software-only EV simulator
  evaluation/              Replay, labels, and scoring
  models_assets/           Local inference models
  tests/                   Unit and integration fixtures
frontend/src/
  main.tsx                 Browser entry point
  pages/                   Landing and the seven application pages
  layouts/                 Responsive shell and sidebar
  components/              Shared cockpit and UI components
  hooks/                   Live streams and view state
  services/                Typed REST and WebSocket clients
docs/                      Specification, architecture, and phased plan
```

## Analytics, simulation, evaluation, and settings interfaces

| Interface | Purpose |
|---|---|
| `GET /api/analytics?range=…&start=…&end=…` | Reuses dashboard aggregates and adds event average, longest duration, and severity counts. Custom dates are UTC. |
| `GET /api/history/{sessions|events}` | Filtered and paginated read-only records. Supports date range, literal search `q`, `session`, event `severity` and `event_type`, and sorting. |
| `GET /api/history/{sessions|events}/csv` | Filtered CSV with UTC timestamps, formula-safe text, and a 10,000-row export limit. |
| `GET /api/settings`, `GET /api/settings/defaults`, `PUT /api/settings` | Read, load defaults, or validate and persist monitoring and overlay settings in a JSON sidecar. The existing `/api/config` remains compatible with calibration and now validates and persists threshold edits. |
| `GET /api/evaluation/limits`, `POST /api/evaluation/jobs` | Read limits and reserve an isolated local replay job with optional CSV intervals and a condition label. |
| `PUT /api/evaluation/jobs/{id}/video` | Stream the exact declared video byte count as a raw binary body into the job's temporary file, then start offline processing. |
| `GET /api/evaluation/jobs/{id}`, `DELETE /api/evaluation/jobs/{id}` | Read progress or the in-memory report, or request cooperative cancellation. |
| Existing `/ws/telemetry` | Live AI simulator receives a fresh active webcam-derived state and the existing simulated EV values. Manual mode uses browser-only state. Neither mode sends hardware messages. |

The replay path uses a file-only OpenCV capture, separate MediaPipe and YOLO model objects, and the same warning state machine. It does not own a monitoring session or write to the event database. No SQLite migrations were required for these phases. See [the implementation plan](IMPLEMENTATION_PLAN.md#phases-4c4e-implementation-contracts) for reporting definitions and evaluation units.



## Phase 5–6 runtime architecture

The local backend owns one camera reader, one face/decision/JPEG worker and one phone inference worker. The camera publishes its newest frame in a single slot. Frames overwritten before the decision worker can consume them are counted. The phone worker accepts one job at a time with no backlog. Its input is a copy made before overlays, and it publishes a timestamped result tagged with the current tracking and settings generation. The decision worker can continue with face signals while that result is pending. A face loss, an old result, a model failure or a changed phone configuration invalidates the relevant cached evidence.

`GET /video_feed` sends a JPEG once per new sequence to each client. All clients share the same encoded frame. `WS /ws/telemetry` sends JSON heartbeats at its own configured rate with a two-second send timeout. Packet timestamps represent capture time using a monotonic clock mapped to Unix time. The browser updates live values up to about five times per second, retains at most 605 plot points, and reports its received message rate independently. JPEG and telemetry can have different transport rates. A packet's sequence identifies the latest encoded JPEG available when published, so it does not always identify the exact frame used for that packet's biometrics.

`GET /api/settings`, `GET /api/settings/defaults` and `PUT /api/settings` carry the persisted performance options and optional neutral profile. Profiles and transport settings apply when saved. The settings JSON is separate from SQLite. SQLite indexes on session start time, event time and session/event time are created on startup. Event rows remain batched and finalization remains transactional. The benchmark does not isolate SQLite contention, so the journal mode stays unchanged. The vision worker retries failed event writes and retains them in memory. Extended database outages are outside the verified envelope.

Offline replay uses the same vision models and evidence rules with recorded video time. It runs YOLO synchronously at the configured frame cadence, so it can differ from live mode when CPU pressure causes drops or cached results to expire. Neither replay nor live diagnostics persists per-frame telemetry.



## Phase 7 local hosting and recovery

The Windows launcher checks loopback port availability before spawning FastAPI and Vite, waits for both health responses, and shuts down only its own children. FastAPI trusts loopback host headers and browser origins by default. Custom development host names and origins can be added explicitly using comma-separated `DRIVESENSE_ALLOWED_HOSTS` and `DRIVESENSE_ALLOWED_ORIGINS`. A failed face model leaves preview, health and stored records accessible. Upload writes use the thread pool and server shutdown cancels active evaluation work so decoder resources and temporary files can close. Authentication and deployment are future work.


## Walkthrough of the live and replay paths

```mermaid
sequenceDiagram
    participant Camera as OpenCV capture
    participant Worker as Vision streamer
    participant Model as Phone worker
    participant API as FastAPI
    participant DB as SQLite
    participant UI as React workspace
    Camera->>Worker: Latest frame and capture timestamp
    Worker->>Worker: MediaPipe, EAR, MAR and solvePnP
    Worker->>Model: Submit eligible frame when worker is ready
    Model-->>Worker: Fresh phone boxes and confidence
    Worker->>Worker: Assess risk and update simulated EV
    Worker->>DB: Persist completed alert episodes
    UI->>API: GET video feed and telemetry WebSocket
    API-->>UI: JPEG sequence and timed JSON readings
    UI->>API: Read overview, history or analytics
    API->>DB: Query recorded sessions and events
    API-->>UI: Typed JSON or filtered CSV
```

`frontend/src/main.tsx` mounts `App.tsx`. React Router selects a page in the workspace shell. Data hooks read the HTTP API through typed services. The live page uses its telemetry hook, while a separate browser image connection receives MJPEG. The simulator accepts either virtual user-selected scenarios or fresh monitoring cues. The replay endpoint decodes an uploaded local clip with an independent worker and optional interval annotations. Replay does not take ownership of the webcam or write monitoring sessions.

## Browser runtime

In Browser AI Mode, React selects the browser monitor and settings, and the shared reporting services route requests to a browser-local adapter. No Python server is needed. The camera session can continue while you navigate the workspace. An intentional stop, a hidden tab or leaving the document releases it. See [browser architecture](BROWSER_AI_ARCHITECTURE.md).
