"""Start the local DriveSense development servers and stop only owned children."""
import argparse
import importlib.util
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent
FRONTEND = ROOT / "frontend"
HOST = "127.0.0.1"
HTTP = build_opener(ProxyHandler({}))


def check_port(port: int):
    with socket.socket() as probe:
        if sys.platform == "win32":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind((HOST, port))
        except OSError as error:
            raise RuntimeError(f"Port {port} is occupied or unavailable. Choose another port or stop its owner yourself.") from error


def wait_until_ready(process, url: str):
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Server exited with code {process.returncode} before serving {url}.")
        try:
            with HTTP.open(url, timeout=1) as response:
                if response.status == 200:
                    return
        except (URLError, OSError):
            time.sleep(.2)
    raise RuntimeError(f"Timed out waiting for {url}.")


def stop_owned(process):
    if process.poll() is not None:
        return
    try:
        process.send_signal(signal.CTRL_BREAK_EVENT if sys.platform == "win32" else signal.SIGINT)
        process.wait(timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend-port", type=int, default=8000)
    parser.add_argument("--frontend-port", type=int, default=5173)
    args = parser.parse_args()
    ports = (args.backend_port, args.frontend_port)
    if len(set(ports)) != 2 or any(not 1 <= port <= 65535 for port in ports):
        parser.error("Use two different ports between 1 and 65535.")

    children = []
    try:
        for port in ports:
            check_port(port)
        required = ("fastapi", "uvicorn", "cv2", "mediapipe", "ultralytics", "torch", "psutil", "websockets")
        missing = [package for package in required if importlib.util.find_spec(package) is None]
        if missing:
            raise RuntimeError("Backend dependencies missing: " + ", ".join(missing) + ". Use the Windows runbook.")
        assets = ROOT / "backend" / "models_assets"
        for name in ("face_landmarker.task", "yolov8n.pt"):
            model = assets / name
            if not model.is_file() or model.stat().st_size == 0:
                raise RuntimeError(f"Required model missing or empty: {model}")
        node = shutil.which("node")
        vite = FRONTEND / "node_modules" / "vite" / "bin" / "vite.js"
        if not node or not vite.is_file():
            raise RuntimeError("Node.js or Vite is missing. Run npm.cmd ci inside frontend.")
        backend_url = f"http://{HOST}:{args.backend_port}"
        frontend_url = f"http://{HOST}:{args.frontend_port}"
        print(f"Starting DriveSense AI at {frontend_url} with API at {backend_url}", flush=True)
        flags = subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform == "win32" else 0
        backend = subprocess.Popen([sys.executable, "-m", "uvicorn", "backend.main:app", "--host", HOST,
                                    "--port", str(args.backend_port), "--timeout-graceful-shutdown", "5"],
                                   cwd=ROOT, creationflags=flags)
        children.append(backend)
        wait_until_ready(backend, backend_url + "/")
        env = {**os.environ, "DRIVESENSE_BACKEND_URL": backend_url}
        frontend = subprocess.Popen([node, str(vite), "--host", HOST, "--port", str(args.frontend_port), "--strictPort"],
                                    cwd=FRONTEND, env=env, creationflags=flags)
        children.append(frontend)
        wait_until_ready(frontend, frontend_url + "/health")
        print(f"Dashboard: {frontend_url}/dashboard\nAPI docs: {backend_url}/docs\nPress Ctrl+C to stop both servers.", flush=True)
        while all(child.poll() is None for child in children):
            time.sleep(.35)
        raise RuntimeError("A server exited unexpectedly. Check the process output above.")
    except KeyboardInterrupt:
        return 0
    except (OSError, RuntimeError) as error:
        print(f"DriveSense startup: {error}", file=sys.stderr)
        return 1
    finally:
        for child in reversed(children):
            stop_owned(child)


if __name__ == "__main__":
    raise SystemExit(main())
