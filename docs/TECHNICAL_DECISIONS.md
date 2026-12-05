# Technical Decisions

## 1. Local Python FastAPI + SSE Sidecar Service vs. In-Process Node Addons

- **Decision**: Run a dedicated modular Python HTTP + Server-Sent Events (SSE) service bound strictly to `127.0.0.1` (ephemeral/configured port), supervised by Electron's main process.
- **Rationale**: `faster-whisper`, `silero-vad`, `pyannote.audio`, `librosa`, and `YAMNet` are native Python ecosystems with mature CUDA/ONNX support on Windows. Isolating them in Python prevents native C++/Python ABI conflicts with Electron 34 / Node.js and keeps the existing Node clipping engine untouched.
- **Communication**: Electron main process communicates over `http://127.0.0.1:<port>` (with per-session shared bearer token for local IPC hygiene) and consumes SSE `/jobs/{jobId}/events`, forwarding typed events to the renderer over Electron IPC.

## 2. Sequential VRAM Scheduling for 12 GB RTX 5070

- **Decision**: Never load Whisper, pyannote, YAMNet, ComfyUI, and Qwen 35B simultaneously into VRAM.
- **Rationale**: On a 12 GB VRAM GPU (RTX 5070 OC) with 32 GB system RAM:
  - Stage 5–6 (`Silero VAD` + `faster-whisper large-v3-turbo` int8/float16): ~2.5–3.5 GB VRAM. Unload model and call `torch.cuda.empty_cache()` after stage completion.
  - Stage 7 (`pyannote.audio` speaker-diarization-3.1): ~1.5–2.5 GB VRAM. Unload after stage completion.
  - Stage 8–9 (`Librosa` CPU + `YAMNet` CPU/ONNX): minimal VRAM (<0.5 GB).
  - Stage 11–14 (`Ollama` `qwen3.5:35b-a3b` or `qwen3:14b`): Ollama manages GPU+CPU layer offloading; explicitly set `keep_alive: 0` when switching to ComfyUI or freeing VRAM for NVENC frame-accurate export.

## 3. Official YouTube IFrame Player API for Highlight Preview

- **Decision**: Embed YouTube's official IFrame Player API (`https://www.youtube.com/iframe_api`) inside `DiscoveryView` for previewing candidate highlights directly against the original livestream, while keeping the existing HTML5 `<video>` `VideoPlayer.tsx` in `EditorView` untouched.
- **Rationale**: Direct `yt-dlp` stream URLs expire after ~6 hours and struggle with 7-hour seek responsiveness in HTML5 `<video>` for multi-hour livestreams. The IFrame Player API seeks instantaneously to any timestamp on a 7-hour VOD and explicitly distinguishes between timestamped URLs (`?t=...`), native YouTube Clips, and independently exported local MP4/MKV files.

## 4. Backward-Compatible SQLite (`sql.js`) + File-Backed Checkpoints

- **Decision**: Persist job metadata, chunks, transcripts, speakers, audio events, candidates, export queue items, metadata, thumbnails, and YouTube upload state in the existing `sql.js` SQLite database, while storing large artifacts (extracted WAV files, chunk manifests, frame PNGs, thumbnails) on disk in the configured workspace/temp directory referenced by file path.
- **Rationale**: Keeps `youtube_cutter.sqlite` lightweight and fast to export/save via `sql.js` while ensuring 4–8 hour audio files never bloat the database.

## 5. YouTube Data API v3 Desktop OAuth 2.0 Loopback

- **Decision**: Implement OAuth 2.0 Authorization Code flow with PKCE using an ephemeral `http://127.0.0.1:<port>/oauth2callback` loopback listener in Electron main process, plus resumable chunked uploads (`uploadType=resumable`).
- **Rationale**: Standard Google Desktop OAuth flow without bundling third-party secrets in source code; users supply their own Google Cloud OAuth Client ID/Secret in Settings (or `.env`), tokens are stored locally in `userData`, and uploads resume reliably across transient network drops.

## 6. Strict Local-Only AI Guarantee

- **Decision**: Zero cloud AI SDKs or fallback paths. All LLM, embedding, ASR, VAD, diarization, acoustic, event, and image generation endpoints target local runtimes (`localhost:11434` Ollama, `127.0.0.1:8188` ComfyUI, local weights).
- **Rationale**: Satisfies privacy mode and offline execution requirements; missing models or offline Ollama/ComfyUI return explicit actionable diagnostics rather than falling back to external APIs.
