"""Download and verify the two provider model assets used by DriveSense AI."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen

MODEL_DIR = Path(__file__).resolve().parent / "backend" / "models_assets"
MODELS = {
    "face_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    ),
    "yolov8n.pt": (
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n.pt",
        "f59b3d833e2ff32e194b5bb8e08d211dc7c5bdf144b90d2c8412c47ccfc83b36",
    ),
}


def verify(path: Path, expected: str):
    with path.open("rb") as artifact:
        actual = hashlib.file_digest(artifact, "sha256").hexdigest()
    if actual != expected:
        raise ValueError(f"SHA-256 mismatch for {path.name}. Keep the existing file and check its provenance.")


def setup(directory: Path, check_only: bool):
    for name, (url, expected) in MODELS.items():
        destination = directory / name
        if destination.exists() or check_only:
            verify(destination, expected)
        else:
            directory.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=directory) as temporary:
                artifact = Path(temporary) / name
                request = Request(url, headers={"User-Agent": "DriveSense-AI-model-setup/1"})
                with urlopen(request, timeout=60) as response, artifact.open("wb") as output:
                    shutil.copyfileobj(response, output)
                verify(artifact, expected)
                # Publish the verified file without replacing a concurrent installation.
                try:
                    os.link(artifact, destination)
                except FileExistsError:
                    verify(destination, expected)
        print(f"Verified {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, default=MODEL_DIR)
    parser.add_argument("--check-only", action="store_true", help="Verify local files without downloading.")
    args = parser.parse_args()
    try:
        setup(args.directory, args.check_only)
    except (OSError, ValueError) as error:
        print(f"Model setup failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
