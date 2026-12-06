# DriveSense AI contributor guide

DriveSense AI is a local driver monitoring application for EV research and demonstration. It uses a webcam to identify signs of drowsiness and distraction, presents live telemetry and alerts, and records sessions for review. All EV responses are simulation-only. Keep the project free of real vehicle controls, actuator commands, CAN bus integration, and hardware braking or hazard outputs.

## Stack

- Frontend uses React, TypeScript, Vite, Tailwind CSS, React Router, and Recharts.
- Backend uses Python, FastAPI, OpenCV, MediaPipe Tasks, Ultralytics YOLOv8n, WebSockets, and SQLite.
- React Router belongs to the target frontend. Check the existing manifests before assuming any package is installed.

## Implementation conventions

- Use [PROJECT_SPEC.md](docs/PROJECT_SPEC.md) for scope, [ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries, and [IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) for phased work and Windows commands.
- Keep Python typed at module boundaries and TypeScript types aligned with API payloads. Use descriptive names and include units in fields where ambiguity matters, such as `speed_kph` and `duration_sec`.
- Separate capture, vision measurements, risk rules, session ownership, storage, transport, and simulation. Keep routes thin and keep browser components free of backend risk rules.
- Preserve working source paths, API behavior, settings, and readable SQLite history. Reuse existing detectors, pipeline logic, and UI components where appropriate. When changing an existing contract, document the change and check its callers. Use migrations for database changes and retain existing records.
- Distinguish live, recorded, synthetic, stale, and unavailable data in the API and UI. Never present hardcoded or generated values, sample charts, simulated EV signals, or missing measurements as actual detection results. Use explicit missing values and show a readable status.
- Keep model paths and service URLs configurable when changing those areas. Use monotonic elapsed time for event timing and UTC timestamps for records.

## Interface

Use the shared midnight navy and electric blue palette from the specification. Keep visual and audible alerts accessible, provide text beside status colors, and support keyboard navigation, reduced motion, responsive layouts, and the collapsible sidebar. Reuse shared components and styles. Keep simulation and demo labels visible wherever those data appear.

## Verification and communication

Use deterministic vision and risk tests with explicit timestamps, temporary SQLite databases for API tests, and fake or replay inputs for automated browser tests. Use labeled, consented recordings and stationary webcam checks for evaluation. Measure quality and latency before claiming results. Report what ran, what passed, what failed, and what remains unverified. Explain important decisions in beginner-friendly language by describing the problem, the change, and what the user will observe.
