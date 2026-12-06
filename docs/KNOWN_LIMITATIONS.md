# Known limitations

- DriveSense AI is a localhost engineering prototype. EV responses and CAN messages are software simulations. The project has no automotive certification or validated driver-safety claims.
- Automated verification uses synthetic or controlled inputs. Held-out labelled driver footage was unavailable. Real-world detection accuracy, false-alarm rate, event delay, duration error and difficult lighting and eyewear behaviour remain unmeasured.
- Physical camera behaviour, actual audible playback and long-session thermal behaviour require a manual stationary pass. Benchmarks quantify processing and transport using a controlled source.
- The head estimate measures orientation. The phone detector estimates visible object presence. Session duration includes unobserved periods, and the alert-derived score is heuristic.
- Replay needs an installed decoder. Temporary video is removed on normal completion, error or cancellation. An OS crash or forced process kill can leave temporary files. Recent reports are held in an in-memory job history.
- Host and browser origin checks are configured for local use. The prototype has no user authentication or TLS. Anyone with access to the local machine can interact with the API. Public deployment needs access controls, retention and upload policies, and a dependency security review.
- Legacy open session records remain open when an end time cannot be verified. The live worker identifies the currently active session separately.


- When stopping FastAPI separately with a video client still connected, an open MJPEG stream can keep an HTTP task alive until Uvicorn reaches its graceful-shutdown timeout. Leave the monitor or stop Vite first for an ordinary shutdown.

## Browser AI

The browser load depends on network access to the provider assets, secure-context camera permission and compatible WASM and graphics support. Processing rates depend on the device and currently use synchronous SDK calls. Browser archives do not sync across devices. The browser evaluation page explains the methodology. Recorded clip evaluation requires the Python application. Individual phones, glasses, lighting, recovery, and audible warnings need hands-on testing.
