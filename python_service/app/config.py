from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List, Optional
from pydantic import BaseModel, Field


STAGES: List[Dict[str, str]] = [
    {"id": "initializing", "label": "Initializing analysis"},
    {"id": "retrieving_audio", "label": "Retrieving livestream audio"},
    {"id": "extracting_audio", "label": "Extracting audio"},
    {"id": "preparing_chunks", "label": "Preparing audio chunks"},
    {"id": "voice_activity", "label": "Detecting voice activity"},
    {"id": "transcription", "label": "Transcribing speech"},
    {"id": "speaker_diarization", "label": "Detecting speakers"},
    {"id": "acoustic_analysis", "label": "Analyzing acoustic features"},
    {"id": "audio_events", "label": "Classifying audio events"},
    {"id": "combining_segments", "label": "Combining transcript segments"},
    {"id": "conversation_context", "label": "Understanding conversation context"},
    {"id": "user_context_prompt", "label": "Applying user context prompt"},
    {"id": "discovering_highlights", "label": "Discovering candidate highlights"},
    {"id": "ranking_candidates", "label": "Ranking candidates"},
    {"id": "finalizing", "label": "Finalizing recommendations"},
]

STAGE_ORDER: List[str] = [s["id"] for s in STAGES]
STAGE_LABELS: Dict[str, str] = {s["id"]: s["label"] for s in STAGES}

DEFAULT_CATEGORIES: List[str] = [
    "Jumpscare",
    "Funny moment",
    "Unexpected event",
    "Rage / frustration",
    "Celebration",
    "Epic gameplay",
    "Boss fight",
    "Discord interaction",
    "Argument",
    "Interesting conversation",
    "Emotional reaction",
    "Other",
]


class ServiceConfig(BaseModel):
    host: str = "127.0.0.1"
    port: int = int(os.environ.get("YT_AI_PORT", "8765"))
    data_dir: Path = Path(
        os.environ.get("YT_AI_DATA_DIR", str(Path.cwd() / ".ai_workspace"))
    )
    models_cache_dir: Path = Path(
        os.environ.get("YT_AI_MODELS_DIR", str(Path.home() / ".cache" / "yt-cutter-ai"))
    )
    ollama_base_url: str = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
    primary_llm_model: str = os.environ.get("PRIMARY_LLM_MODEL", "qwen3.5:35b-a3b")
    secondary_llm_model: str = os.environ.get("SECONDARY_LLM_MODEL", "qwen3:14b")
    embedding_model: str = os.environ.get("EMBEDDING_MODEL", "nomic-embed-text:latest")
    asr_model: str = os.environ.get("ASR_MODEL", "large-v3-turbo")
    asr_compute_device: str = os.environ.get("ASR_DEVICE", "auto")  # auto | cuda | cpu
    asr_compute_type: str = os.environ.get("ASR_COMPUTE_TYPE", "auto")
    diarization_model: str = os.environ.get(
        "DIARIZATION_MODEL", "pyannote/speaker-diarization-3.1"
    )
    comfyui_url: str = os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188")
    ytdlp_path: str = os.environ.get("YTDLP_PATH", "yt-dlp")
    ffmpeg_path: str = os.environ.get("FFMPEG_PATH", "ffmpeg")
    ffprobe_path: str = os.environ.get("FFPROBE_PATH", "ffprobe")
    max_concurrency: int = int(os.environ.get("MAX_CONCURRENCY", "1"))
    max_cpu_threads: int = int(os.environ.get("MAX_CPU_THREADS", "6"))
    vram_budget_mb: int = int(os.environ.get("VRAM_BUDGET_MB", "11000"))
    local_only_mode: bool = True
    auth_token: Optional[str] = os.environ.get("YT_AI_AUTH_TOKEN")

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.models_cache_dir.mkdir(parents=True, exist_ok=True)


def get_config() -> ServiceConfig:
    cfg = ServiceConfig()
    cfg.ensure_dirs()
    return cfg
