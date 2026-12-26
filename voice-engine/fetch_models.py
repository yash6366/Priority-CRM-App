"""Downloads the local models at fixed versions and checks them against models.json.

    python fetch_models.py models tts-kn stt-kn whisper-small llm embed

Interrupted downloads continue when it is run again. See THIRD-PARTY.md for sizes and licences.
To check files that are already here, without the internet: node tools/voice-service.mjs check
"""

import hashlib
import json
import os
import subprocess
import sys

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "models.json"), encoding="utf-8") as f:
    MODELS = json.load(f)


def checksum(path: str) -> str:
    x = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            x.update(block)
    return x.hexdigest()


def fetch(root: str, name: str) -> None:
    model = MODELS[name]
    for file, wanted in model["files"].items():
        out = os.path.join(root, name, *file.split("/"))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        for _ in range(50):
            if os.path.exists(out) and os.path.getsize(out) == wanted["size"]:
                break
            subprocess.run(["curl", "-sSL", "-C", "-", "--retry", "5", "-o", out, f"https://huggingface.co/{model['repo']}/resolve/{model['revision']}/{file}"], check=False)
        if not os.path.exists(out) or os.path.getsize(out) != wanted["size"] or checksum(out) != wanted["sha256"]:
            raise SystemExit(f"{name}: {file} did not arrive correctly. Delete it and run this again.")
        print("ok", name, file, flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 3 or any(n not in MODELS for n in sys.argv[2:]):
        raise SystemExit(__doc__ + "\nModels: " + ", ".join(MODELS))
    for n in sys.argv[2:]:
        fetch(sys.argv[1], n)
