# DriveSense AI stationary demonstration

Use a desk, even lighting, a webcam and a quiet room. Obtain consent before recording or replaying anyone's footage. Begin with the Balanced preset.

## Windows startup and shutdown

Use the existing Python 3.11 environment and the pinned frontend install. Node.js 24 was used for verification. See the [Windows setup](IMPLEMENTATION_PLAN.md#windows-runbook) for installation.

```powershell
.\.venv\Scripts\python.exe run_system.py
```

Open http://127.0.0.1:5173/. Press Ctrl+C in the launcher terminal to stop its servers. The launcher refuses occupied ports. To use alternate ports, add `--backend-port 18109 --frontend-port 15179`. Close other webcam applications before a physical demonstration.

For separate startup, run these in two PowerShell terminals from the project root. Press Ctrl+C in each terminal to stop its server.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 5
```

```powershell
Set-Location frontend
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

## Demonstration sequence

1. Open the landing page, follow **How it works**, then select **Launch Dashboard**. Review the database totals and date filters.
2. In Settings select Balanced, save, and capture a neutral baseline while facing forward. Review the medians, select **Apply reference**, and save settings.
3. Open Live Monitoring. Start a session if needed. Check the image, overlays, biometrics and connection status. Try **Test audio**, mute and fullscreen.
4. While seated, try ordinary blinking, sustained closure, a held mouth opening, a head turn and a visible phone. Return to neutral between cues. Check warnings and recovery. The phone model reports object presence.
5. Open the EV Safety Simulator, enable virtual ignition and exercise manual warnings and critical slowdown. Try Live AI while a monitoring session is active. Review the virtual CAN display. Use the labelled manual mode if live signals are unreliable.
6. Return to the monitor and end the session. Review its elapsed time and heuristic score. Inspect Analytics and Event History and export the filtered records.
7. In Testing and Evaluation use a short consented clip. Add CSV intervals if available, then review the decoded frames and export the report. Expect **Not Yet Evaluated** when comparable ground truth is absent.
8. Review performance diagnostics. If CPU load is high, try Performance, save, and recheck phone observations.

## Troubleshooting and manual acceptance

- [ ] Check physical camera initialization, unplug and recovery. Release other webcam apps and check Windows camera access if the feed is unavailable.
- [ ] Check face, eyes, mouth, orientation and phone overlays with a stationary participant. Improve lighting or remove glare if tracking is degraded.
- [ ] Confirm audible playback, mute and fullscreen. Check the output device and browser tab mute settings if audio is silent.
- [ ] Verify session debrief, summary counts, history, filtering and CSV for the just-completed session.
- [ ] Exercise manual and live simulation and verify calibration persistence. Check both terminals and the frontend proxy if the backend is offline.
- [ ] Verify offline replay. Check codec, extension and duration if a video is rejected.
- [ ] Observe a longer physical webcam session for temperatures, frame pacing and recovery.

## Hosted rehearsal

Open [the hosted application](https://drive-sense-ai.vercel.app/) on a compatible HTTPS browser. Use Live Monitoring and Start Session while seated. Confirm the permission prompt, model states and real EAR, MAR and pose values. Leave the same browser tab visible when switching to the EV simulator so it can read the active session. Use Stop camera before sharing the window or leaving the workspace. Browser-local reports appear after session finalization.
