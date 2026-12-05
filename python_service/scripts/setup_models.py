"""
Explicit local setup and benchmarking utility for the Local AI Audio Service.
Does NOT download large weights automatically during normal app execution.
Run explicitly:
    python python_service/scripts/setup_models.py --check
    python python_service/scripts/setup_models.py --benchmark-ollama
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_config
from app.pipeline.ollama_client import OllamaClient


def check_environment() -> int:
    cfg = get_config()
    packages = [
        "fastapi",
        "uvicorn",
        "pydantic",
        "httpx",
        "psutil",
        "numpy",
        "scipy",
        "soundfile",
        "PIL",
        "faster_whisper",
        "silero_vad",
        "pyannote.audio",
        "librosa",
        "onnxruntime",
        "torch",
    ]
    print("=== Python Audio Intelligence Environment Check ===")
    for pkg in packages:
        try:
            present = importlib.util.find_spec(pkg) is not None
        except ModuleNotFoundError:
            present = False
        print(f"  [{'OK' if present else 'MISSING'}] {pkg}")

    ollama = OllamaClient(cfg.ollama_base_url)
    health = ollama.check_health()
    print(f"\n=== Ollama ({cfg.ollama_base_url}) ===")
    if health["available"]:
        print("  Installed models:", ", ".join(health["models"]))
    else:
        print("  Unavailable:", health["error"])
    return 0


def benchmark_ollama() -> int:
    cfg = get_config()
    ollama = OllamaClient(cfg.ollama_base_url)
    health = ollama.check_health()
    if not health["available"]:
        print("Ollama unavailable:", health["error"])
        return 1

    models_to_test = [m for m in [cfg.primary_llm_model, cfg.secondary_llm_model] if ollama.has_model(m)]
    if not models_to_test:
        print("Neither primary nor secondary model found in Ollama.")
        return 1

    sample_prompt = (
        "Transcript [124.0s-138.0s] (en, speaker_1): Wait what was that?! Bro that jumpscare got me!\n"
        "Acoustics: peak=-2.5dB, spike=0.88, vocal_intensity=screaming_or_loud_reaction.\n"
        "Return JSON with title, category, and score."
    )
    results = []
    for model in models_to_test:
        t0 = time.time()
        out = ollama.generate_json(
            model,
            "Return valid JSON: {\"title\": str, \"category\": str, \"score\": int}",
            sample_prompt,
            keep_alive="0",
        )
        dt = time.time() - t0
        results.append({"model": model, "elapsed_seconds": round(dt, 2), "output": out})
        print(f"Benchmark [{model}]: {dt:.2f}s -> {json.dumps(out)}")
    return 0


def download_whisper(model_name: str) -> int:
    cfg = get_config()
    whisper_dir = cfg.models_cache_dir / "whisper"
    whisper_dir.mkdir(parents=True, exist_ok=True)
    print(f"Downloading faster-whisper '{model_name}' to {whisper_dir} for offline use...")
    from faster_whisper import WhisperModel

    WhisperModel(
        model_name,
        device="cpu",
        compute_type="int8",
        download_root=str(whisper_dir),
        local_files_only=False,
    )
    print(f"Successfully cached faster-whisper '{model_name}' locally.")
    return 0


def download_pyannote(hf_token: str | None) -> int:
    import os

    token = hf_token or os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN")
    if not token:
        print("HF_TOKEN is required once to download pyannote/speaker-diarization-3.1.")
        return 1
    cfg = get_config()
    print(f"Downloading {cfg.diarization_model} for offline use...")
    from pyannote.audio import Pipeline

    try:
        Pipeline.from_pretrained(cfg.diarization_model, token=token)
    except TypeError:
        Pipeline.from_pretrained(cfg.diarization_model, use_auth_token=token)
    print("Successfully cached pyannote speaker diarization model locally.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Local AI setup & benchmark helper")
    parser.add_argument("--check", action="store_true", help="Check installed Python & Ollama dependencies")
    parser.add_argument("--benchmark-ollama", action="store_true", help="Benchmark local Qwen models via Ollama")
    parser.add_argument("--download-whisper", type=str, metavar="MODEL", help="Explicitly download & cache a faster-whisper model (e.g. large-v3-turbo)")
    parser.add_argument("--download-pyannote", action="store_true", help="Explicitly download & cache pyannote/speaker-diarization-3.1 (uses HF_TOKEN)")
    parser.add_argument("--hf-token", type=str, default=None, help="Optional Hugging Face token for gated pyannote model download")
    args = parser.parse_args()

    if args.download_whisper:
        return download_whisper(args.download_whisper)
    if args.download_pyannote:
        return download_pyannote(args.hf_token)
    if args.benchmark_ollama:
        return benchmark_ollama()
    return check_environment()


if __name__ == "__main__":
    raise SystemExit(main())
