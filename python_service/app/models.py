from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


StageStatus = Literal["pending", "running", "completed", "skipped", "failed"]
JobStatus = Literal[
    "queued",
    "running",
    "paused",
    "completed",
    "failed",
    "cancelled",
]


class AnalysisConfigPayload(BaseModel):
    ollama_base_url: str = "http://127.0.0.1:11434"
    primary_model: str = "qwen3.5:35b-a3b"
    secondary_model: str = "qwen3:14b"
    embedding_model: str = "nomic-embed-text:latest"
    use_secondary_model: bool = False
    asr_model: str = "large-v3-turbo"
    asr_device: str = "auto"
    language_hint: str = "auto"  # auto | en | hi | gu
    enable_vad: bool = True
    enable_diarization: bool = True
    enable_acoustics: bool = True
    enable_audio_events: bool = True
    enable_embeddings: bool = False
    chunk_duration_seconds: int = 60
    overlap_seconds: int = 5
    context_padding_before_seconds: int = 10
    context_padding_after_seconds: int = 15
    min_clip_duration_seconds: int = 10
    max_clip_duration_seconds: int = 90
    detection_sensitivity: float = 0.55
    highlight_threshold: int = 55
    enabled_categories: List[str] = Field(default_factory=list)
    max_concurrency: int = 1
    local_only_mode: bool = True


class CreateAnalysisJobRequest(BaseModel):
    job_id: str
    video_id: str
    video_url: str
    title: str = "Untitled Livestream"
    channel: str = "Unknown Channel"
    duration_seconds: float = 0.0
    local_media_path: Optional[str] = None
    user_prompt: Optional[str] = None
    config: AnalysisConfigPayload = Field(default_factory=AnalysisConfigPayload)


class StageProgressInfo(BaseModel):
    id: str
    label: str
    status: StageStatus = "pending"
    completed_chunks: int = 0
    total_chunks: int = 0
    failed_chunks: int = 0
    last_completed_range: Optional[str] = None
    current_range: Optional[str] = None
    current_operation: str = ""
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    error: Optional[str] = None


class AnalysisProgressEvent(BaseModel):
    jobId: str
    stage: str
    stageLabel: str
    status: JobStatus
    overallProgress: int
    completedChunks: int
    totalChunks: int
    failedChunks: int = 0
    processedDurationSeconds: float
    totalDurationSeconds: float
    currentOperation: str
    processingSpeed: Optional[str] = None
    elapsedSeconds: float
    estimatedRemainingSeconds: Optional[float] = None
    lastCompletedChunk: Optional[str] = None
    currentChunk: Optional[str] = None
    stages: List[StageProgressInfo] = Field(default_factory=list)
    candidateCount: int = 0
    error: Optional[str] = None


class WordTimestamp(BaseModel):
    word: str
    start: float
    end: float
    probability: float = 1.0


class TranscriptSegment(BaseModel):
    id: str
    job_id: str
    chunk_index: int
    start: float
    end: float
    text: str
    language: str = "unknown"
    speakerId: str = "speaker_unknown"
    confidence: float = 0.0
    words: List[WordTimestamp] = Field(default_factory=list)


class SpeakerProfile(BaseModel):
    id: str
    job_id: str
    speaker_label: str
    display_name: str
    total_duration_seconds: float = 0.0
    segment_count: int = 0
    sample_audio_path: Optional[str] = None
    sample_start: Optional[float] = None
    sample_end: Optional[float] = None


class AcousticChunkMetrics(BaseModel):
    chunk_index: int
    start: float
    end: float
    track_name: str = "mix"
    rms_mean: float = 0.0
    rms_peak: float = 0.0
    db_peak: float = -60.0
    dynamic_range_db: float = 0.0
    sudden_spike_score: float = 0.0
    pitch_mean_hz: float = 0.0
    pitch_std_hz: float = 0.0
    speaking_rate_wps: float = 0.0
    vocal_intensity_label: str = "normal"
    spike_timestamps: List[float] = Field(default_factory=list)


class AudioEventRecord(BaseModel):
    id: str
    job_id: str
    chunk_index: int
    start: float
    end: float
    event_type: str
    raw_label: str
    confidence: float
    track_name: str = "mix"


class HighlightCandidate(BaseModel):
    id: str
    job_id: str
    title: str
    start: float
    end: float
    duration: float
    score: int
    category: str
    languages: List[str] = Field(default_factory=list)
    speakers: List[str] = Field(default_factory=list)
    transcript_excerpt: str = ""
    what_happened: str = ""
    why_detected: str = ""
    what_speakers_said: str = ""
    audio_events_summary: str = ""
    why_interesting: str = ""
    confidence: float = 0.0
    prompt_relevance: float = 0.0
    source_window_ids: List[str] = Field(default_factory=list)


class MetadataGenerationRequest(BaseModel):
    title_seed: str = ""
    category: str = "Other"
    transcript_excerpt: str = ""
    explanation: str = ""
    speakers: List[str] = Field(default_factory=list)
    languages: List[str] = Field(default_factory=list)
    ollama_base_url: str = "http://127.0.0.1:11434"
    model: str = "qwen3.5:35b-a3b"
    fallback_model: str = "qwen3:14b"


class GeneratedClipMetadata(BaseModel):
    title_suggestions: List[str]
    description: str
    tags: List[str]
    hashtags: List[str]
    suggested_youtube_category: str
    model_used: str


class ThumbnailStyleAnalyzeRequest(BaseModel):
    channel_id: str
    channel_title: str = ""
    thumbnail_urls: List[str] = Field(default_factory=list)
    local_image_paths: List[str] = Field(default_factory=list)


class ThumbnailGenerateRequest(BaseModel):
    clip_id: str
    video_path: Optional[str] = None
    video_url: Optional[str] = None
    start_time: float = 0.0
    end_time: float = 10.0
    title: str = ""
    category: str = ""
    transcript_excerpt: str = ""
    style_profile: Optional[Dict[str, Any]] = None
    comfyui_url: str = "http://127.0.0.1:8188"
    local_image_model: str = ""
    candidate_count: int = 4
    width: int = 1280
    height: int = 720
    output_format: str = "png"


class SemanticSearchRequest(BaseModel):
    job_id: str
    query: str
    top_k: int = 10
    ollama_base_url: str = "http://127.0.0.1:11434"
    embedding_model: str = "nomic-embed-text:latest"
