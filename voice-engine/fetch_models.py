"""Downloads the optional local speech models at fixed versions and checks them.

    python fetch_models.py models tts-kn stt-kn whisper-small llm

Interrupted downloads continue when it is run again. See THIRD-PARTY.md for sizes and licences.
"""

import fnmatch
import hashlib
import json
import os
import subprocess
import sys
import urllib.request

MODELS = {
    "tts-kn": ("sulabhkatiyar/indic-tiny-tts-kannada", "94eeabb26d06168ea4c9a0e5fe0b0cefa7a65bfa", ["LICENSE.md", "MANIFEST.json", "README.md", "config.json", "indic_tiny_tts/*", "onnx/*"]),
    "stt-kn": ("adalat-ai/koyal-kn-120m-1.0-onnx", "6ec535ac40b50f7046f17fa1f5eea32360acdefd", ["README.md", "config.json", "vocab.txt", "*.int8.onnx"]),
    "whisper-small": ("Systran/faster-whisper-small", "536b0662742c02347bc0e980a01041f333bce120", ["*"]),
    "llm": ("unsloth/gemma-4-E2B-it-qat-GGUF", "66a399f68ddd113b06dff02fca9523e55465d11d", ["README.md", "gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf"]),
}


def checksum(path: str) -> str:
    x = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            x.update(block)
    return x.hexdigest()


def fetch(root: str, name: str) -> None:
    repo, revision, wanted = MODELS[name]
    with urllib.request.urlopen(f"https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true", timeout=30) as r:
        listing = json.load(r)
    if listing["sha"] != revision:
        raise SystemExit(f"{name}: the published version is not the one this was tested with.")
    for item in listing["siblings"]:
        file, size = item["rfilename"], item["size"]
        if ".." in file or not any(fnmatch.fnmatch(file, w) for w in wanted):
            continue
        out = os.path.join(root, name, *file.split("/"))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        for _ in range(50):
            if os.path.exists(out) and os.path.getsize(out) == size:
                break
            subprocess.run(["curl", "-sSL", "-C", "-", "--retry", "5", "-o", out, f"https://huggingface.co/{repo}/resolve/{revision}/{file}"], check=False)
        expected = (item.get("lfs") or {}).get("sha256")
        if os.path.getsize(out) != size or (expected and checksum(out) != expected):
            raise SystemExit(f"{name}: {file} did not arrive correctly. Delete it and run this again.")
        print("ok", name, file, flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 3 or any(n not in MODELS for n in sys.argv[2:]):
        raise SystemExit(__doc__ + "\nModels: " + ", ".join(MODELS))
    for n in sys.argv[2:]:
        fetch(sys.argv[1], n)
