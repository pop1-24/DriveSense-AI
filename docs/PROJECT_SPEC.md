# DriveSense AI project specification

DriveSense AI monitors a driver using a locally connected webcam. It surfaces signs of drowsiness or distraction, records monitoring sessions and events, and demonstrates EV safety responses in software. This document describes the target application. The existing prototype implements a subset of it.

## Functional requirements

| Page | Required behavior |
|---|---|
| Landing Page `/` | Introduce DriveSense AI and provide clear entry points to the dashboard and live monitoring. Identify the EV response as simulation. Visiting the page alone must not initiate camera capture. |
| Overview Dashboard `/dashboard` | Show monitoring and connection status, current session details, recent events, and summaries from completed sessions. Display loading, empty, unavailable, and error states. |
| Live Monitoring `/monitor` | Start and end a session, view live webcam video, toggle overlays independently of detection, and see EAR, MAR, head orientation, phone presence, data freshness, and current alert causes. Provide readable visual alerts and user-controlled audio. |
| Analytics `/analytics` | Filter by date and session source. Show event counts by type and severity, alert duration and safety-score trends, and session comparisons. Explain chart units, denominators, and scoring. Use a visible sample count or unavailable state when data is sparse. |
| EV Safety Simulator `/simulator` | Choose a reproducible scenario, set simulated starting speed, play or pause, and reset. Show speed, battery, power, hazards, intervention state, and a timeline. Allow an explicitly labeled live-risk input when monitoring is active. |
| Event History `/history` | Browse sessions and related events with pagination and date, severity, type, and source filters. Show session duration, event details, and saved safety score. |
| Testing and Evaluation `/evaluation` | Run scripted inputs or replay labeled, consented local clips. Compare expected and observed events, inspect missed and extra alerts, and view evaluation metrics with model and settings versions. |
| Settings `/settings` | Configure supported thresholds, durations, camera selection, overlays, and audio. Validate ranges and related thresholds, show save errors, and provide documented defaults. Preserve saved settings between sessions. |

## Detection and alerts

- Capture timestamped webcam frames through OpenCV and expose source, readiness, and freshness. Report busy or disconnected cameras, missing models, face loss, invalid pose, and stale data. Allow explicitly selected demo and replay modes with persistent labels.
- Use MediaPipe landmarks to compute eye aspect ratio (EAR) and mouth aspect ratio (MAR). Combine ratio thresholds with sustained durations so ordinary blinks and brief mouth movements do not automatically trigger alerts.
- Estimate pitch, yaw, and roll with OpenCV and evaluate sustained head deviation. Describe head orientation as a proxy for attention.
- Detect visible phones with YOLOv8n. Use independently configurable inference and overlay behavior, fixed inference scheduling, confidence thresholds, and result expiry. Describe the output as phone presence unless additional evidence of use has been evaluated.
- Smooth noisy measurements, apply elapsed-time thresholds and recovery delays, and combine cues into a severity with contributing causes. Keep validity and severity separate so tracking loss cannot appear as confirmed attention. Visual and audio alerts should follow state transitions, with audio enabled through a user action.

## Sessions, SQLite, and analytics

- Persist session identity, source, start and end times, status, settings snapshot or version, and derived summary. Persist events with cause, severity, timing, relevant measurement and units, and optional simulated speed at onset.
- Finalize active events and summary together when a session ends. Repeated end requests return the same completed summary. Preserve existing databases through versioned migrations.
- Derive analytics from persisted records. Default driver analytics to live sessions and make replay and demo data explicitly selectable. If historical signal charts are introduced, store sampled telemetry with defined cadence and retention. Frame recording requires explicit user action.
- Document the safety-score formula and its version. Explain that it summarizes logged events and that insufficient tracking limits what can be inferred from it.

## EV safety simulation

- Simulate cruise, advisory alerts, and escalating intervention with virtual slowdown, hazards, and regenerative power. Use elapsed simulation time and allow same-input replay.
- Label all speed, power, battery, hazards, and intervention values as simulated. Manual takeover changes only simulator state. Define what reset does when a risk remains active.
- Keep simulation independent of physical vehicle devices and control interfaces. A hardware-free setup must support all evaluation scenarios.

## Visual design

| Token | Color | Use |
|---|---|---|
| Background | `#0B1120` | Midnight navy application canvas |
| Surface | `#151E2E` | Cards and sidebar |
| Raised surface | `#202D41` | Popovers and active panels |
| Border | `#2C3A50` | Panel boundaries and dividers |
| Accent | `#38BDF8` | Electric blue focus and actions |
| Primary text | `#F1F5F9` | Main copy and labels |
| Secondary text | `#94A3B8` | Supporting copy and units |
| Normal / Caution / Critical | `#10B981` / `#F59E0B` / `#EF4444` | Status indicators paired with text or icons |

Use Inter or a system sans fallback, JetBrains Mono with tabular numerals for telemetry, and shared components for buttons, panels, tables, and status badges. Use a collapsible desktop sidebar and compact mobile navigation. Prioritize the live feed and alert state on small screens. Verify contrast, visible focus, chart readability, and reduced-motion behavior.


## Phase 7 demonstration scope

The demonstration is stationary and local. Dashboard and history summarize actual recorded sessions and events. The monitor separately displays unavailable, synthetic and stale evidence. Debrief duration is elapsed session time and the heuristic score derives from logged alerts. The simulator uses virtual drivers, vehicle state and CAN output. See the [demonstration guide](DEMO_GUIDE.md) and [known limitations](KNOWN_LIMITATIONS.md).

## Browser-hosted mode

The public frontend runs actual face and phone model inference after explicit browser camera permission. Browser-local records support the overview, analytics and history. Local Python Mode continues to provide SQLite, YOLOv8 and offline video evaluation. EV safety interventions remain software simulations.
