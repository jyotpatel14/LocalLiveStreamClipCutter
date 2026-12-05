# Local AI Architecture

## 1. End-to-End Component Topology

```mermaid
flowchart TD
    subgraph Renderer ["Electron Renderer (React 19 + Zustand)"]
        Home["HomeView (Protected)"]
        Editor["EditorView + ExportModal (Protected)"]
        Discovery["DiscoveryView (15-Stage Progress + Candidates + YT IFrame)"]
        Queue["ExportQueue & PublishView (Metadata + ComfyUI + YouTube)"]
        Settings["SettingsView (Clipper + Local AI + Privacy)"]
    end

    subgraph Main ["Electron Main Process (Node.js)"]
        IPC["IPC Router"]
        ExportSvc["ExportService (Protected Clipping Engine)"]
        YT["YouTubeService (Protected)"]
        QueueSvc["ExportQueueService (Calls ExportService)"]
        JobMgr["AnalysisJobManager"]
        PyMgr["PythonServiceManager (127.0.0.1)"]
        YTPub["YouTubePublishService (OAuth2 + Data API v3)"]
        DB["DatabaseService (sql.js)"]
    end

    subgraph Python ["Local Python Audio Intelligence Service (127.0.0.1)"]
        API["FastAPI + SSE Progress Stream"]
        Orch["15-Stage Persistent Orchestrator"]
        Extract["FFmpeg / yt-dlp Audio Extractor"]
        VAD["Silero VAD"]
        ASR["faster-whisper (en / hi / gu)"]
        Diarize["pyannote.audio"]
        Acoustics["Librosa Feature Extractor"]
        Events["YAMNet Classifier"]
        Discover["Hierarchical Qwen Highlight Engine"]
        Embed["Nomic Semantic Search"]
        Thumb["Frame Extractor + Style Profiler + ComfyUI Client"]
    end

    subgraph LocalRuntimes ["Local AI Runtimes"]
        Ollama["Ollama (localhost:11434): qwen3.5:35b-a3b / qwen3:14b / nomic-embed-text"]
        Comfy["ComfyUI (localhost:8188)"]
    end

    Home & Editor --> IPC --> ExportSvc & YT
    Discovery & Queue --> IPC
    IPC --> JobMgr & QueueSvc & YTPub & DB
    QueueSvc --> ExportSvc
    JobMgr <--> PyMgr <--> API
    API --> Orch
    Orch --> Extract --> VAD --> ASR --> Diarize --> Acoustics --> Events --> Discover
    Discover --> Ollama
    Discover --> Embed --> Ollama
    API --> Thumb --> Comfy
```

---

## 2. Local Model Inventory & Responsibilities

| Model / Tool | Role | Hardware Target | Notes |
|---|---|---|---|
| `qwen3.5:35b-a3b` (23 GB) | Primary contextual reasoning, prompt interpretation, highlight scoring, explanations, metadata | GPU + CPU hybrid offload via Ollama | Benchmark throughput before defaulting |
| `qwen3:14b` (9.3 GB) | Secondary/faster reasoning model under memory pressure | GPU (fits comfortably in 12 GB VRAM) | User-selectable fallback |
| `nomic-embed-text:latest` (274 MB) | Semantic transcript & reference search | GPU / CPU via Ollama | Optional / on-demand |
| `faster-whisper` (`large-v3-turbo` / `large-v3`) | Multilingual ASR (English, Hindi, Gujarati + code-switching) | CUDA (`float16`/`int8_float16`) or CPU | Preserves original scripts & profanity |
| `Silero VAD` | Speech activity boundaries & chunk segmentation | CPU / ONNX | Eliminates hallucination on silence |
| `pyannote.audio` | Local speaker diarization & speaker turns | CUDA / CPU (cached HF weights) | One-time explicit setup |
| `Librosa` | RMS energy, peak dB, dynamic range, pitch F0, speaking rate | CPU | Multi-track OBS aware |
| `YAMNet` | Local acoustic event classification (laughter, scream, explosion, music) | CPU / ONNX / TF | Contextualized by Qwen |
| `ComfyUI` | Local 1280×720 thumbnail generation from gameplay frames + style profile | GPU (12 GB VRAM, sequential) | Optional; no cloud fallback |

---

## 3. Observed Local Hardware Benchmarks (RTX 5070 12 GB + Ryzen 7 9700X + 32 GB RAM)

Measured via `python python_service/scripts/setup_models.py --benchmark-ollama`:

| Model | Disk Size | Cold Load + JSON Inference Time | Recommendation |
|---|---|---|---|
| `qwen3.5:35b-a3b` | 23 GB | **143.73 s** (hybrid GPU + CPU RAM offload) | Primary deep contextual reasoning when runtime budget allows |
| `qwen3:14b` | 9.3 GB | **19.98 s** (fits comfortably in 12 GB VRAM) | ~7.2× faster; recommended via UI selector for rapid 4–8h livestream sweeps |
