# DriveSense AI on Vercel

Repository: [pop1-24/DriveSense-AI](https://github.com/pop1-24/DriveSense-AI). Existing project: `drive-sense-ai`. Production domain: [drive-sense-ai.vercel.app](https://drive-sense-ai.vercel.app).

| Setting | Value |
| --- | --- |
| Root directory | frontend |
| Framework | Vite |
| Install | npm ci |
| Build | npm run build |
| Output | dist |
| Preview and production environment | VITE_APP_MODE=browser |
| Production branch | main |

Vercel serves the React bundle. The rewrite in `frontend/vercel.json` supports React Router direct links. The project has no cloud Python backend, models at rest, SQLite, or uploaded recordings. The SDK and WASM are in the frontend build. The configured provider serves model assets only when a visitor starts a session.

## Local build and check

```powershell
Push-Location frontend
npm.cmd ci
$env:VITE_APP_MODE = 'browser'
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1 --port 15180 --strictPort
```

From a separate project-root terminal, check the browser build.

```powershell
.\.venv\Scripts\python.exe -B -m backend.tests.browser_ai http://127.0.0.1:15180
```

The optional `--camera-fixture path.y4m` supplies a controlled face video to Chrome. It tests integration and actual inference, and cannot establish real driver accuracy. Use the model readiness, permission, denial and camera cleanup checks in the browser and verify that no Python requests are sent. Remove `VITE_APP_MODE` from the PowerShell session before using the local Python launcher.

## Future deployments

Push a feature branch to GitHub and confirm a Preview build in the existing Vercel project. Verify the Preview workflow and browser permissions before merging to main. The Vercel Git integration builds main for production. Verify the deployment's commit and each route, including a hard refresh at /monitor. If the Git integration needs reconnection, select the renamed private GitHub repository in Vercel Project Settings, then confirm the root and variables above. For CLI use, authenticate with `vercel login`, link the existing project using `vercel link --project drive-sense-ai` from the project root, and deploy from a clean checkout with `vercel` or `vercel --prod` after verification. Confirm the active account and project before deploying.

## Verified release

The Browser AI code is commit 478b8ddadc251981843102042631b30eb27e4a28. The protected Preview and public production alias both passed the Chrome browser suite on December 7, 2026. It covered all eight direct routes and refreshes, desktop and mobile widths, camera permission denial, actual Face Landmarker measurements and both model initializations on a controlled webcam fixture, track cleanup, browser history and settings, EV manual mode, and zero Python API or WebSocket requests. A separate controlled labelled phone crop produced a genuine EfficientDet detection. This does not validate real driving accuracy.

The production camera policy allowed same-origin permission. Requests for Python database, YOLO weight and environment file paths returned the public SPA shell. The GitHub repository remains private.
