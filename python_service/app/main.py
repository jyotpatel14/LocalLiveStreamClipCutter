from __future__ import annotations

import asyncio
import importlib.util
import json
from pathlib import Path
from typing import Any, Dict, Optional

import psutil
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from .config import STAGES, get_config
from .models import (
    CreateAnalysisJobRequest,
    MetadataGenerationRequest,
    SemanticSearchRequest,
    ThumbnailGenerateRequest,
    ThumbnailStyleAnalyzeRequest,
)
from .pipeline.embeddings import semantic_search_transcript
from .pipeline.metadata_generator import generate_clip_metadata
from .pipeline.ollama_client import OllamaClient
from .pipeline.orchestrator import AnalysisOrchestrator
from .pipeline.thumbnail_service import (
    analyze_channel_thumbnail_style,
    check_comfyui_health,
    generate_thumbnails_local,
)
from .storage import JobStore

cfg = get_config()
store = JobStore(cfg.data_dir / "analysis_jobs.sqlite")
orchestrator = AnalysisOrchestrator(cfg, store)

app = FastAPI(title="YouTube Clipper Local AI Audio Service", version="1.0.0")


def _verify_token(x_ai_token: Optional[str]) -> None:
    if cfg.auth_token and x_ai_token != cfg.auth_token:
        raise HTTPException(status_code=401, detail="Invalid local AI service token")


def _has_pkg(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except ModuleNotFoundError:
        return False


@app.get("/ping")
def ping() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/health")
def health() -> Dict[str, Any]:
    ollama = OllamaClient(cfg.ollama_base_url, local_only_mode=cfg.local_only_mode)
    ollama_status = ollama.check_health()
    comfy_status = check_comfyui_health(cfg.comfyui_url)
    vm = psutil.virtual_memory()
    return {
        "status": "ok",
        "stages": STAGES,
        "system": {
            "cpu_percent": psutil.cpu_percent(interval=0.05),
            "ram_total_mb": round(vm.total / (1024 * 1024)),
            "ram_available_mb": round(vm.available / (1024 * 1024)),
        },
        "capabilities": {
            "faster_whisper": _has_pkg("faster_whisper"),
            "silero_vad": _has_pkg("silero_vad"),
            "pyannote_audio": _has_pkg("pyannote.audio"),
            "librosa": _has_pkg("librosa"),
            "onnxruntime": _has_pkg("onnxruntime"),
            "torch": _has_pkg("torch"),
        },
        "ollama": ollama_status,
        "comfyui": comfy_status,
    }


@app.post("/jobs")
def create_and_start_job(
    req: CreateAnalysisJobRequest, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    progress = orchestrator.start_job(req)
    return {"job": store.get_job(req.job_id), "progress": progress.model_dump()}


@app.get("/jobs")
def list_jobs(x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    return {"jobs": store.list_jobs()}


@app.get("/jobs/{job_id}")
def get_job(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    job = store.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    return {
        "job": job,
        "progress": orchestrator.build_progress_snapshot(job_id).model_dump(),
        "candidates": [c.model_dump() for c in store.get_candidates(job_id)],
        "speakers": [s.model_dump() for s in store.get_speakers(job_id)],
        "audio_events": [e.model_dump() for e in store.get_audio_events(job_id)],
    }


@app.get("/jobs/{job_id}/transcript")
def get_transcript(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    return {
        "segments": [s.model_dump() for s in store.get_transcripts(job_id)],
        "speakers": [sp.model_dump() for sp in store.get_speakers(job_id)],
    }


@app.post("/jobs/{job_id}/pause")
def pause_job(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    ok = orchestrator.pause_job(job_id)
    return {"paused": ok}


@app.post("/jobs/{job_id}/resume")
def resume_job(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    progress = orchestrator.resume_job(job_id)
    return {"progress": progress.model_dump()}


@app.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    ok = orchestrator.cancel_job(job_id)
    return {"cancelled": ok}


@app.delete("/jobs/{job_id}")
def delete_job(job_id: str, x_ai_token: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    orchestrator.cancel_job(job_id)
    store.delete_job(job_id)
    return {"deleted": True}


class RetryStageBody(BaseModel):
    stage_id: Optional[str] = None


@app.post("/jobs/{job_id}/retry-stage")
def retry_stage(
    job_id: str,
    body: RetryStageBody,
    x_ai_token: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    progress = orchestrator.retry_stage(job_id, body.stage_id)
    return {"progress": progress.model_dump()}


class RenameSpeakerBody(BaseModel):
    display_name: str


@app.patch("/jobs/{job_id}/speakers/{speaker_id}")
def rename_speaker(
    job_id: str,
    speaker_id: str,
    body: RenameSpeakerBody,
    x_ai_token: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    updated = store.rename_speaker(job_id, speaker_id, body.display_name.strip())
    if not updated:
        raise HTTPException(status_code=404, detail="Speaker not found")
    return {"speaker": updated.model_dump()}


@app.get("/jobs/{job_id}/speakers/{speaker_id}/sample")
def get_speaker_sample(job_id: str, speaker_id: str):
    speakers = store.get_speakers(job_id)
    match = next((s for s in speakers if s.id == speaker_id), None)
    if not match or not match.sample_audio_path or not Path(match.sample_audio_path).exists():
        raise HTTPException(status_code=404, detail="Speaker audio sample unavailable")
    return FileResponse(match.sample_audio_path, media_type="audio/wav")


@app.get("/jobs/{job_id}/events")
async def stream_job_events(job_id: str, request: Request):
    job = store.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found")

    loop = asyncio.get_running_loop()
    queue = orchestrator.subscribe(job_id, loop)

    async def event_generator():
        try:
            initial = orchestrator.build_progress_snapshot(job_id)
            yield f"data: {initial.model_dump_json()}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"data: {ev.model_dump_json()}\n\n"
                    if ev.status in {"completed", "failed", "cancelled", "paused"}:
                        break
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            orchestrator.unsubscribe(job_id, queue)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/search/semantic")
def semantic_search(
    req: SemanticSearchRequest, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    ollama = OllamaClient(base_url=req.ollama_base_url, local_only_mode=True)
    results = semantic_search_transcript(
        store, req.job_id, req.query, ollama, req.embedding_model, req.top_k
    )
    return {"results": results}


@app.post("/metadata/generate")
def generate_metadata(
    req: MetadataGenerationRequest, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    res = generate_clip_metadata(req)
    return res.model_dump()


@app.post("/thumbnails/style-profile")
def analyze_style_profile(
    req: ThumbnailStyleAnalyzeRequest, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    return analyze_channel_thumbnail_style(req)


@app.post("/thumbnails/generate")
def generate_thumbnails(
    req: ThumbnailGenerateRequest, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    return generate_thumbnails_local(req, cfg.ffmpeg_path, cfg.data_dir)


class DownloadPyannoteBody(BaseModel):
    hf_token: str


@app.post("/models/pyannote/download")
def download_pyannote_weights(
    body: DownloadPyannoteBody, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    token = body.hf_token.strip()
    if not token:
        raise HTTPException(status_code=400, detail="Hugging Face token is required.")
    try:
        from pyannote.audio import Pipeline

        try:
            Pipeline.from_pretrained(cfg.diarization_model, token=token)
        except TypeError:
            Pipeline.from_pretrained(cfg.diarization_model, use_auth_token=token)
        return {"cached": True, "model": cfg.diarization_model}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed caching pyannote weights: {exc}")


class DownloadWhisperBody(BaseModel):
    model_name: str = "large-v3"


@app.post("/models/whisper/download")
def download_whisper_weights(
    body: DownloadWhisperBody, x_ai_token: Optional[str] = Header(default=None)
) -> Dict[str, Any]:
    _verify_token(x_ai_token)
    whisper_dir = cfg.models_cache_dir / "whisper"
    whisper_dir.mkdir(parents=True, exist_ok=True)
    try:
        from faster_whisper import WhisperModel

        WhisperModel(
            body.model_name,
            device="cpu",
            compute_type="int8",
            download_root=str(whisper_dir),
            local_files_only=False,
        )
        return {"cached": True, "model": body.model_name}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed caching Whisper model: {exc}")
