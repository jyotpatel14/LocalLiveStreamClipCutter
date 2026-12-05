# Configuration & Local Setup Guide

## 1. Local Hardware & Installed Models

Verified workstation profile:
- **CPU**: AMD Ryzen 7 9700X | **RAM**: 32 GB
- **GPU**: NVIDIA GeForce RTX 5070 OC (12,227 MiB VRAM) | **OS**: Windows
- **Ollama Models Verified**:
  - `qwen3.5:35b-a3b` (23 GB) — Primary deep reasoning model
  - `qwen3:14b` (9.3 GB) — Fast 12 GB VRAM-friendly alternative
  - `nomic-embed-text:latest` (274 MB) — Local semantic transcript embeddings

---

## 2. Python Audio Service Setup

Create or use Python 3.10+ and install dependencies explicitly:

```powershell
python -m pip install -r python_service/requirements.txt
# For CUDA GPU acceleration on RTX 5070:
# python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu124
```

Verify local environment & benchmark Ollama:

```powershell
python_service\.venv\Scripts\python.exe python_service/scripts/setup_models.py --check
python_service\.venv\Scripts\python.exe python_service/scripts/setup_models.py --benchmark-ollama
```

### Explicit One-Time Local Weight Caching (Offline After Setup)
Runtime analysis loads weights strictly offline (`local_files_only=True`) and never silently downloads models from Hugging Face during a job. Cache weights explicitly once:

1. **faster-whisper ASR weights**:
```powershell
python_service\.venv\Scripts\python.exe python_service/scripts/setup_models.py --download-whisper large-v3-turbo
```

2. **`pyannote.audio` speaker diarization weights**:
   - Accept model terms for `pyannote/speaker-diarization-3.1` on Hugging Face.
   - Cache once with your token:
```powershell
python_service\.venv\Scripts\python.exe python_service/scripts/setup_models.py --download-pyannote --hf-token hf_YOUR_TOKEN
```
   - Subsequent runs load strictly offline (`local_files_only=True`).

---

## 3. ComfyUI & YouTube OAuth Setup

- **ComfyUI**: Start ComfyUI locally at `http://127.0.0.1:8188` with at least one checkpoint model in `ComfyUI/models/checkpoints`. Configure endpoint and model in **Settings → Local Thumbnail Generation**.
- **YouTube OAuth 2.0**: Create a Google Cloud **Desktop App** OAuth Client ID (YouTube Data API v3 enabled) and paste Client ID / Client Secret into **Settings → Export Queue & YouTube OAuth 2.0 Credentials**. Never commit credentials or `youtube_oauth_tokens.json` to git.

---

## 4. Settings Reference (`settings.json`)

All original flat `AppSettings` keys remain intact; new sections are nested under:
- `localAi`: Ollama URL, primary/secondary/embedding/ASR/diarization models, compute device, concurrency, Python path & port.
- `audioAnalysis`: chunk duration (`60s`), overlap (`5s`), padding (`10s` before / `15s` after), min/max clip duration (`10s`–`90s`), score threshold (`55`), feature toggles, enabled categories.
- `thumbnailGen`: ComfyUI endpoint, local image model, candidate count (`4`), `1280×720`, PNG/JPG.
- `exportQueue`: output directory, format, naming convention, retention days.
- `privacy`: `localOnlyMode: true` (blocks any non-local AI URLs).
