# DriveSense AI performance benchmarks

## Windows CPU comparison

Measured on an AMD Ryzen 5 7535U with six cores and 12 logical processors, Windows build 26200, Python 3.11, OpenCV 5.1.0 and PyTorch 2.15.0+cpu. The installed PyTorch build reported CUDA unavailable. Both runs used the existing MediaPipe Face Landmarker and YOLOv8n assets, a temporary SQLite database, a temporary settings path and loopback port 18107. No hardware acceleration packages were installed.

The harness supplies 640 × 480 blank frames at a target 25 Hz and calls real MediaPipe and YOLO models. After real landmark inference, it injects a valid geometric result to consistently exercise YOLO scheduling. One MJPEG reader and one WebSocket reader sample the server. The comparison uses a six-second collection window per client after a two-second startup wait, which still captured first-call YOLO initialization. CPU uses process time relative to one logical core, so values can exceed 100%. MJPEG counts delivered multipart sequences. This fixture tests system throughput. It cannot measure detection accuracy or physical webcam FPS.

| Measurement | Original | Optimized |
| --- | ---: | ---: |
| Capture FPS | 7.3 | 22.7 |
| Face inference calls/s | 7.3 | 22.7 |
| YOLO inference calls/s | 2.0 | 3.6 |
| MJPEG delivered FPS | 7.3 | 20.4 |
| MJPEG distinct sequences | 44 | 123 |
| WebSocket messages/s | 9.5 | 10.1 |
| Distinct video sequence IDs observed per WebSocket second | 7.3 | 10.0 |
| Face call mean / p95, ms | 5.85 / 7.58 | 6.77 / 10.91 |
| YOLO call mean / p95, ms | 534.19 / 5,882.99 | 272.20 / 53.46 |
| Backend and model startup to health response, ms | 948 | 793 |
| Process CPU, one core = 100% | 380.2% | 459.1% |
| Process RSS at end, MiB | 461.3 | 467.4 |
| Capture overwrites reported | Uninstrumented | 0 |
| Tail diagnostics, processing mean / p95, ms | 20.7 / uninstrumented | 7.4 / 16.0 |

Six seconds gives a small sample, especially for YOLO. The optimized p95 excludes its slowest call because of the sample count, while the original p95 includes its slowest call. Do not interpret the p95 difference as a stable speedup ratio. Tail diagnostics use a rolling four-second window instead of the full benchmark window. The original timing included inline phone inference in frame processing. The optimized timing measures the main processing path while phone inference runs separately. Faster delivery consumed more CPU and modestly more memory in this comparison.

A separate 30-second optimized smoke run delivered 713 distinct JPEGs at 23.7 FPS. It measured 24.3 capture and face frames/s, 5.6 phone calls/s, 10.4 WebSocket messages/s, one capture overwrite, 640.3% CPU and 465.9 MiB RSS. This is a short transport soak under synthetic load. It does not establish long-session thermals, browser render FPS or physical webcam behaviour.

## Reproduce

Run in PowerShell from the repository root with the existing Windows environment. Check that the benchmark port is free. Choose an unused port if needed. The script starts and stops its own server. For a before-and-after comparison, run the same script against each source snapshot with identical dependencies and power settings. Use repeated cold and warmed runs when comparing percentiles.

```powershell
Get-NetTCPConnection -LocalPort 18107 -State Listen -ErrorAction SilentlyContinue
.\.venv\Scripts\python.exe -B -m backend.benchmark_pipeline --port 18107 --seconds 6
.\.venv\Scripts\python.exe -B -m backend.benchmark_pipeline --port 18107 --seconds 30
```

| Preset | YOLO cadence (eligible frames) | JPEG quality | Video FPS limit | Telemetry target (messages/s) |
| --- | ---: | ---: | ---: | ---: |
| Performance | 6 | 60 | 16 | 6 |
| Balanced | 4 | 75 | 30 | 10 |
| Detection-focused | 2 | 85 | 30 | 15 |

Start with **Balanced**. If the demonstration laptop is CPU or thermally constrained, try **Performance**, save settings and check phone evidence freshness again. Lower sampling cadence can miss short appearances or leave phone observations unavailable between results. **Detection-focused** schedules phone checks more frequently and increases video quality and bandwidth. Camera resolution remains a 640 × 480 request. The actual camera format depends on the driver. Presets apply at runtime after saving.

## Detection evaluation procedure

No suitable labelled recording set was available for this phase. The application still exports comparable sample counts, precision, recall, F1, accuracy and false-positive rate for supplied interval annotations. Invalid samples are excluded on a per-signal basis. For a reproducible comparison, record stationary, consented clips covering neutral posture, blinking, prolonged eye closure, speech, yawning, head turns, visible phones, missing faces and lighting changes. Reserve separate drivers or sessions as held-out data before adjusting thresholds. Write `start_sec,end_sec,label` CSV annotations with consistent definitions. Upload the same clips and labels through Testing and Evaluation on both versions, export reports, and compare the number of labelled and comparable points as well as metrics.

Event-level delay and duration accuracy and false alerts per valid observation hour remain pending. Before reporting them, define one-to-one matching of predicted and annotated intervals by category, report the start-time difference and duration error on matches, and count unmatched alerts only over annotated time with valid measurements. Keep replay results and live release validation separate. Synthetic tests establish application behaviour and transport measurements.



## Phase 7 regression repeat

The 30-second controlled harness was repeated on port 18109 after the backend origin and lifecycle changes. It delivered 689 distinct JPEGs at 23.0 FPS versus 713 at 23.7 FPS in Phase 6. Capture and face inference ran at 23.7 FPS, YOLO at 4.6 calls/s and WebSocket delivery at 10.3 messages/s. Process CPU averaged 477.9% of one logical core and ending RSS was 465.7 MiB. One capture overwrite was reported and the capture buffer capacity was one. The tail frame-processing mean and p95 were 7.6 ms and 16.0 ms. YOLO timing varied substantially, so use repeated runs to compare cold-start and tail latency. The performance harness uses the backend directly. Physical camera throughput, long-session thermals and labelled detection accuracy remain pending.

## Browser integration timing

A Chrome headless integration run with a controlled portrait capture measured a rolling sample of 17.5 capture frames/s, 7.1 face calls/s, and 2.5 object calls/s on the Windows development machine. This was a functional check with a short observation window, not a throughput benchmark for physical cameras or mobile devices. The runtime prioritizes recent frames. Consider the Performance preset on slower hardware.

A later production run with a controlled portrait measured 13.4 capture frames/s, 6.5 facial calls/s, and 2.6 object calls/s, with a rolling processing mean of 118 ms and p95 of 200 ms. A separate controlled phone crop run measured 68 ms mean and 213 ms p95 on local preview. Short runs and warm-up vary. The browser pipeline still needs worker isolation and broader device profiling before making responsiveness guarantees.
