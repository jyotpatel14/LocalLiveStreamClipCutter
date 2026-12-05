from __future__ import annotations

import asyncio
import json
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import psutil

from ..config import STAGE_LABELS, STAGE_ORDER, ServiceConfig
from ..models import (
    AnalysisConfigPayload,
    AnalysisProgressEvent,
    CreateAnalysisJobRequest,
)
from ..storage import JobStore, utc_now
from .acoustics import AcousticAnalyzer
from .audio_events import AudioEventClassifier
from .audio_extractor import (
    extract_speech_and_analysis_audio,
    prepare_audio_chunks,
    resolve_youtube_audio_source,
)
from .diarizer import SpeakerDiarizer, assign_speakers_to_segments, cluster_speakers_locally
from .embeddings import index_job_transcripts
from .highlight_discovery import HighlightDiscoveryEngine, build_analysis_windows
from .ollama_client import OllamaClient
from .transcriber import WhisperTranscriber
from .vad import SileroVadProcessor


class JobCancelledException(Exception):
    """Raised when user cancels an active analysis job."""


class JobPausedException(Exception):
    """Raised when user pauses an active analysis job."""


class AnalysisOrchestrator:
    """
    Persistent, resumable 15-stage livestream analysis orchestrator.
    - Never fakes progress with timers; derives percentages & ETAs strictly from
      completed stages, processed chunks, and observed processing throughput.
    - Schedules GPU models sequentially to respect the 12 GB VRAM budget.
    """

    def __init__(self, config: ServiceConfig, store: JobStore) -> None:
        self.config = config
        self.store = store
        self._threads: Dict[str, threading.Thread] = {}
        self._pause_flags: Dict[str, threading.Event] = {}
        self._cancel_flags: Dict[str, threading.Event] = {}
        self._subscribers: Dict[str, List[tuple[asyncio.AbstractEventLoop, asyncio.Queue[AnalysisProgressEvent]]]] = {}
        self._sub_lock = threading.Lock()
        self.recover_interrupted_jobs()

    def recover_interrupted_jobs(self) -> None:
        """Mark any jobs left 'running' or 'queued' from a prior terminated process as resumable 'paused'."""
        for job in self.store.list_jobs():
            if job.get("status") in {"running", "queued"}:
                self.store.update_job(
                    job["job_id"],
                    status="paused",
                    current_operation="Interrupted on previous exit — click Resume to continue from last checkpoint",
                )

    def subscribe(
        self, job_id: str, loop: asyncio.AbstractEventLoop
    ) -> asyncio.Queue[AnalysisProgressEvent]:
        q: asyncio.Queue[AnalysisProgressEvent] = asyncio.Queue(maxsize=200)
        with self._sub_lock:
            self._subscribers.setdefault(job_id, []).append((loop, q))
        return q

    def unsubscribe(
        self, job_id: str, q: asyncio.Queue[AnalysisProgressEvent]
    ) -> None:
        with self._sub_lock:
            subs = self._subscribers.get(job_id, [])
            self._subscribers[job_id] = [(l, qq) for (l, qq) in subs if qq is not q]

    def _broadcast(self, event: AnalysisProgressEvent) -> None:
        with self._sub_lock:
            subs = list(self._subscribers.get(event.jobId, []))
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(self._enqueue_drop_oldest, q, event)
            except Exception:
                pass

    @staticmethod
    def _enqueue_drop_oldest(
        q: asyncio.Queue[AnalysisProgressEvent], event: AnalysisProgressEvent
    ) -> None:
        if q.full():
            try:
                q.get_nowait()
            except asyncio.QueueEmpty:
                pass
        q.put_nowait(event)

    def start_job(self, req: CreateAnalysisJobRequest) -> AnalysisProgressEvent:
        self.store.create_job(req)
        return self._launch_worker(req.job_id)

    def resume_job(self, job_id: str) -> AnalysisProgressEvent:
        job = self.store.get_job(job_id)
        if not job:
            raise KeyError(f"Analysis job not found: {job_id}")
        return self._launch_worker(job_id)

    def retry_stage(self, job_id: str, stage_id: Optional[str] = None) -> AnalysisProgressEvent:
        stages = self.store.get_stages(job_id)
        target_stage = stage_id
        if not target_stage:
            failed = [s for s in stages if s.status == "failed"]
            target_stage = failed[0].id if failed else None

        if target_stage:
            self.store.update_stage(
                job_id,
                target_stage,
                status="pending",
                error=None,
                current_operation="Queued for retry",
            )
        return self._launch_worker(job_id)

    def pause_job(self, job_id: str) -> bool:
        if job_id in self._pause_flags:
            self._pause_flags[job_id].set()
            return True
        self.store.update_job(job_id, status="paused", current_operation="Paused by user")
        self._emit_snapshot(job_id)
        return True

    def cancel_job(self, job_id: str) -> bool:
        if job_id in self._cancel_flags:
            self._cancel_flags[job_id].set()
            return True
        self.store.update_job(job_id, status="cancelled", current_operation="Cancelled by user")
        self._emit_snapshot(job_id)
        return True

    def _launch_worker(self, job_id: str) -> AnalysisProgressEvent:
        existing = self._threads.get(job_id)
        if existing and existing.is_alive():
            return self.build_progress_snapshot(job_id)

        self._pause_flags[job_id] = threading.Event()
        self._cancel_flags[job_id] = threading.Event()
        self.store.update_job(job_id, status="running", error=None)

        t = threading.Thread(
            target=self._run_job_thread, args=(job_id,), daemon=True, name=f"ai-job-{job_id}"
        )
        self._threads[job_id] = t
        t.start()
        return self.build_progress_snapshot(job_id)

    def _check_control_flags(self, job_id: str) -> None:
        if self._cancel_flags.get(job_id) and self._cancel_flags[job_id].is_set():
            raise JobCancelledException("Analysis cancelled by user.")
        if self._pause_flags.get(job_id) and self._pause_flags[job_id].is_set():
            raise JobPausedException("Analysis paused by user. Progress saved.")

    def build_progress_snapshot(
        self,
        job_id: str,
        *,
        completed_chunks: int = 0,
        total_chunks: int = 0,
        failed_chunks: int = 0,
        processed_duration: float = 0.0,
        processing_speed: Optional[str] = None,
        estimated_remaining: Optional[float] = None,
        last_completed_chunk: Optional[str] = None,
        current_chunk: Optional[str] = None,
    ) -> AnalysisProgressEvent:
        job = self.store.get_job(job_id)
        if not job:
            raise KeyError(f"Job not found: {job_id}")
        stages = self.store.get_stages(job_id)
        candidates = self.store.get_candidates(job_id)
        cur_stage = job["current_stage"]

        # Calculate real overall progress from actual stage & chunk states
        stage_weights = {
            "initializing": 2,
            "retrieving_audio": 10,
            "extracting_audio": 8,
            "preparing_chunks": 5,
            "voice_activity": 8,
            "transcription": 25,
            "speaker_diarization": 10,
            "acoustic_analysis": 6,
            "audio_events": 6,
            "combining_segments": 3,
            "conversation_context": 8,
            "user_context_prompt": 3,
            "discovering_highlights": 3,
            "ranking_candidates": 2,
            "finalizing": 1,
        }
        total_w = sum(stage_weights.values())
        done_w = 0.0
        for st in stages:
            w = stage_weights.get(st.id, 1)
            if st.status in {"completed", "skipped"}:
                done_w += w
            elif st.status == "running" and st.total_chunks > 0:
                done_w += w * (st.completed_chunks / st.total_chunks)

        overall_pct = 100 if job["status"] == "completed" else min(99, int(round((done_w / total_w) * 100)))

        # Use active running stage metrics if caller didn't override
        active_st = next((s for s in stages if s.id == cur_stage), None)
        if active_st and total_chunks == 0 and active_st.total_chunks > 0:
            completed_chunks = active_st.completed_chunks
            total_chunks = active_st.total_chunks
            failed_chunks = active_st.failed_chunks
            last_completed_chunk = last_completed_chunk or active_st.last_completed_range
            current_chunk = current_chunk or active_st.current_range

        return AnalysisProgressEvent(
            jobId=job_id,
            stage=cur_stage,
            stageLabel=STAGE_LABELS.get(cur_stage, cur_stage),
            status=job["status"],
            overallProgress=overall_pct,
            completedChunks=completed_chunks,
            totalChunks=total_chunks,
            failedChunks=failed_chunks,
            processedDurationSeconds=round(processed_duration, 2),
            totalDurationSeconds=round(float(job.get("duration_seconds") or 0.0), 2),
            currentOperation=job.get("current_operation") or "",
            processingSpeed=processing_speed,
            elapsedSeconds=round(float(job.get("elapsed_seconds") or 0.0), 1),
            estimatedRemainingSeconds=estimated_remaining,
            lastCompletedChunk=last_completed_chunk,
            currentChunk=current_chunk,
            stages=stages,
            candidateCount=len(candidates),
            error=job.get("error"),
        )

    def _emit_snapshot(self, job_id: str, **kwargs: Any) -> None:
        ev = self.build_progress_snapshot(job_id, **kwargs)
        self.store.update_job(job_id, overall_progress=ev.overallProgress)
        self._broadcast(ev)

    @staticmethod
    def _fmt_range(start_s: float, end_s: float) -> str:
        def fmt(sec: float) -> str:
            h = int(sec // 3600)
            m = int((sec % 3600) // 60)
            s = int(sec % 60)
            return f"{h:02d}:{m:02d}:{s:02d}"

        return f"{fmt(start_s)} – {fmt(end_s)}"

    def _run_job_thread(self, job_id: str) -> None:
        job = self.store.get_job(job_id)
        if not job:
            return
        cfg = AnalysisConfigPayload.model_validate_json(job["config_json"])
        base_elapsed = float(job.get("elapsed_seconds") or 0.0)
        run_started_at = time.time()

        def elapsed_now() -> float:
            return base_elapsed + (time.time() - run_started_at)

        job_dir = self.config.data_dir / "jobs" / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        stages_by_id = {s.id: s for s in self.store.get_stages(job_id)}

        def is_done(stage_id: str) -> bool:
            st = stages_by_id.get(stage_id)
            return bool(st and st.status in {"completed", "skipped"})

        def begin_stage(stage_id: str, op: str, total_chunks: int = 0) -> None:
            self._check_control_flags(job_id)
            self.store.update_job(
                job_id,
                current_stage=stage_id,
                current_operation=op,
                elapsed_seconds=elapsed_now(),
            )
            self.store.update_stage(
                job_id,
                stage_id,
                status="running",
                started_at=utc_now(),
                total_chunks=total_chunks,
                current_operation=op,
                error=None,
            )
            self._emit_snapshot(job_id, total_chunks=total_chunks)

        def finish_stage(stage_id: str, op: str, completed_chunks: int = 0, total_chunks: int = 0) -> None:
            self.store.update_job(job_id, elapsed_seconds=elapsed_now(), current_operation=op)
            self.store.update_stage(
                job_id,
                stage_id,
                status="completed",
                completed_at=utc_now(),
                completed_chunks=completed_chunks,
                total_chunks=total_chunks,
                current_operation=op,
                current_range=None,
            )
            self._emit_snapshot(job_id, completed_chunks=completed_chunks, total_chunks=total_chunks)

        def skip_stage(stage_id: str, reason: str) -> None:
            self.store.update_stage(
                job_id,
                stage_id,
                status="skipped",
                completed_at=utc_now(),
                current_operation=reason,
            )
            self._emit_snapshot(job_id)

        vad_proc: Optional[SileroVadProcessor] = None
        whisper_proc: Optional[WhisperTranscriber] = None
        diarizer: Optional[SpeakerDiarizer] = None
        loaded_ollama: Optional[OllamaClient] = None
        loaded_ollama_model: Optional[str] = None

        try:
            # Stage 1: Initializing
            if not is_done("initializing"):
                begin_stage("initializing", "Validating local environment and job workspace")
                ollama = OllamaClient(
                    base_url=cfg.ollama_base_url, local_only_mode=cfg.local_only_mode
                )
                health = ollama.check_health()
                if not health["available"]:
                    raise RuntimeError(health["error"])
                finish_stage("initializing", "Local services verified")

            # Stage 2: Retrieving livestream audio
            source_path_str = job.get("local_media_path")
            if not is_done("retrieving_audio"):
                begin_stage("retrieving_audio", "Checking or retrieving livestream audio stream")
                if source_path_str and Path(source_path_str).exists():
                    source_path = Path(source_path_str)
                    dur = float(job.get("duration_seconds") or 0.0)
                else:
                    source_path, dur = resolve_youtube_audio_source(
                        self.config.ytdlp_path, job["video_url"], job_dir / "source"
                    )
                    self.store.update_job(
                        job_id,
                        local_media_path=str(source_path),
                        duration_seconds=dur if dur > 0 else float(job.get("duration_seconds") or 0.0),
                    )
                finish_stage("retrieving_audio", f"Audio source ready ({source_path.name})")
            else:
                source_path = Path(self.store.get_job(job_id)["local_media_path"])  # type: ignore[index]

            # Stage 3: Extracting audio
            audio_meta_json = (self.store.get_job(job_id) or {}).get("audio_tracks_json")
            if not is_done("extracting_audio") or not audio_meta_json:
                begin_stage("extracting_audio", "Extracting 16kHz speech audio & preserving original tracks")
                audio_meta = extract_speech_and_analysis_audio(
                    self.config.ffmpeg_path,
                    self.config.ffprobe_path,
                    source_path,
                    job_dir,
                    progress_cb=lambda msg: self.store.update_job(
                        job_id, current_operation=msg, elapsed_seconds=elapsed_now()
                    ),
                )
                self.store.update_job(
                    job_id,
                    duration_seconds=audio_meta["duration"],
                    audio_tracks_json=json.dumps(audio_meta),
                )
                finish_stage(
                    "extracting_audio",
                    f"Extracted {len(audio_meta['tracks'])} audio track(s)",
                )
            else:
                audio_meta = json.loads(audio_meta_json)

            total_duration = float(audio_meta["duration"])
            speech_wav = Path(audio_meta["speech_wav"])

            # Stage 4: Preparing audio chunks
            chunks = self.store.get_chunks(job_id)
            if not is_done("preparing_chunks") or not chunks:
                begin_stage("preparing_chunks", "Splitting audio into resumable overlapping chunks")
                manifest = prepare_audio_chunks(
                    self.config.ffmpeg_path,
                    speech_wav,
                    total_duration,
                    job_dir,
                    chunk_duration_seconds=cfg.chunk_duration_seconds,
                    overlap_seconds=cfg.overlap_seconds,
                )
                self.store.upsert_chunks(job_id, manifest)
                chunks = self.store.get_chunks(job_id)
                finish_stage(
                    "preparing_chunks",
                    f"Prepared {len(chunks)} audio chunks ({cfg.chunk_duration_seconds}s each)",
                    completed_chunks=len(chunks),
                    total_chunks=len(chunks),
                )

            total_chunks = len(chunks)

            # Stage 5: Voice Activity Detection (Silero VAD)
            if not cfg.enable_vad:
                skip_stage("voice_activity", "Voice activity detection disabled in settings")
            elif not is_done("voice_activity"):
                begin_stage("voice_activity", "Running Silero VAD across audio chunks", total_chunks=total_chunks)
                vad_proc = SileroVadProcessor()
                stage_start_t = time.time()
                done_count = sum(1 for c in chunks if c["vad_done"] == 1)
                last_range: Optional[str] = None

                for c in chunks:
                    self._check_control_flags(job_id)
                    if c["vad_done"] == 1:
                        last_range = self._fmt_range(c["start_time"], c["end_time"])
                        continue
                    cur_range = self._fmt_range(c["start_time"], c["end_time"])
                    self.store.update_stage(
                        job_id,
                        "voice_activity",
                        current_range=cur_range,
                        current_operation=f"Detecting speech in chunk {c['chunk_index'] + 1}/{total_chunks}",
                    )
                    segs, backend = vad_proc.detect_speech_segments(
                        Path(c["file_path"]), chunk_start_offset=c["start_time"]
                    )
                    self.store.mark_chunk_flag(
                        job_id,
                        c["chunk_index"],
                        "vad_done",
                        1,
                        {"vad_segments_json": json.dumps(segs)},
                    )
                    done_count += 1
                    last_range = cur_range
                    self.store.update_stage(
                        job_id,
                        "voice_activity",
                        completed_chunks=done_count,
                        last_completed_range=last_range,
                    )
                    elapsed_stage = time.time() - stage_start_t
                    eta = self._estimate_eta(done_count, total_chunks, elapsed_stage)
                    self._emit_snapshot(
                        job_id,
                        completed_chunks=done_count,
                        total_chunks=total_chunks,
                        processed_duration=c["end_time"],
                        estimated_remaining=eta,
                        last_completed_chunk=last_range,
                        current_chunk=cur_range,
                    )

                vad_proc.unload()
                vad_proc = None
                finish_stage(
                    "voice_activity",
                    f"Voice activity detection complete ({total_chunks} chunks)",
                    completed_chunks=total_chunks,
                    total_chunks=total_chunks,
                )

            chunks = self.store.get_chunks(job_id)

            # Stage 6: Multilingual Transcription (faster-whisper)
            if not is_done("transcription"):
                begin_stage(
                    "transcription",
                    f"Loading faster-whisper ({cfg.asr_model}) locally",
                    total_chunks=total_chunks,
                )
                whisper_proc = WhisperTranscriber(
                    model_name=cfg.asr_model,
                    device=cfg.asr_device,
                    download_root=self.config.models_cache_dir / "whisper",
                )
                stage_start_t = time.time()
                done_count = sum(1 for c in chunks if c["asr_done"] == 1)
                processed_now = 0
                last_range = None

                for c in chunks:
                    self._check_control_flags(job_id)
                    if c["asr_done"] == 1:
                        last_range = self._fmt_range(c["start_time"], c["end_time"])
                        continue
                    cur_range = self._fmt_range(c["start_time"], c["end_time"])
                    op = f"Transcribing audio chunk {c['chunk_index'] + 1}/{total_chunks} ({cur_range})"
                    self.store.update_job(job_id, current_operation=op, elapsed_seconds=elapsed_now())
                    self.store.update_stage(
                        job_id,
                        "transcription",
                        current_range=cur_range,
                        current_operation=op,
                    )

                    vad_segs = (
                        json.loads(c["vad_segments_json"])
                        if c.get("vad_segments_json")
                        else None
                    )
                    segs = whisper_proc.transcribe_chunk(
                        job_id,
                        c["chunk_index"],
                        Path(c["file_path"]),
                        c["start_time"],
                        vad_segments=vad_segs if cfg.enable_vad else None,
                        language_hint=cfg.language_hint,
                    )
                    self.store.replace_chunk_transcripts(job_id, c["chunk_index"], segs)
                    self.store.mark_chunk_flag(job_id, c["chunk_index"], "asr_done", 1)

                    done_count += 1
                    processed_now += 1
                    last_range = cur_range
                    self.store.update_stage(
                        job_id,
                        "transcription",
                        completed_chunks=done_count,
                        last_completed_range=last_range,
                    )
                    elapsed_stage = time.time() - stage_start_t
                    audio_done_now = processed_now * cfg.chunk_duration_seconds
                    speed_str = (
                        f"{audio_done_now / elapsed_stage:.1f}x realtime"
                        if elapsed_stage >= 1.0 and processed_now >= 1
                        else None
                    )
                    eta = self._estimate_eta(processed_now, total_chunks - (done_count - processed_now), elapsed_stage)
                    self._emit_snapshot(
                        job_id,
                        completed_chunks=done_count,
                        total_chunks=total_chunks,
                        processed_duration=c["end_time"],
                        processing_speed=speed_str,
                        estimated_remaining=eta,
                        last_completed_chunk=last_range,
                        current_chunk=cur_range,
                    )

                whisper_proc.unload()
                whisper_proc = None
                finish_stage(
                    "transcription",
                    f"Transcribed {total_chunks} audio chunks (en/hi/gu)",
                    completed_chunks=total_chunks,
                    total_chunks=total_chunks,
                )

            # Stage 7: Speaker Diarization (pyannote.audio)
            if not cfg.enable_diarization:
                skip_stage("speaker_diarization", "Speaker diarization disabled in settings")
            elif not is_done("speaker_diarization"):
                begin_stage(
                    "speaker_diarization",
                    "Identifying speakers via local pyannote.audio",
                    total_chunks=total_chunks,
                )
                diarizer = SpeakerDiarizer(model_id=self.config.diarization_model)
                all_turns: List[Dict[str, object]] = []
                diar_ready = diarizer.load()

                if not diar_ready:
                    # Fallback to local acoustic MFCC + AgglomerativeClustering so multi-speaker
                    # conversations (e.g. 5-speaker podcasts) are still separated locally with zero tokens
                    self.store.update_stage(
                        job_id,
                        "speaker_diarization",
                        current_operation="pyannote not cached; clustering speakers locally via MFCC embeddings...",
                    )
                    segs = self.store.get_transcripts(job_id)
                    local_turns = cluster_speakers_locally(speech_wav, segs)
                    updated_segs, profiles = assign_speakers_to_segments(
                        job_id, segs, local_turns, self.config.ffmpeg_path, speech_wav, job_dir
                    )
                    for c_idx in {s.chunk_index for s in updated_segs}:
                        self.store.replace_chunk_transcripts(
                            job_id, c_idx, [s for s in updated_segs if s.chunk_index == c_idx]
                        )
                    self.store.upsert_speakers(job_id, profiles)
                    finish_stage(
                        "speaker_diarization",
                        f"Identified {len(profiles)} speaker(s) via local acoustic clustering (pyannote optional)",
                        completed_chunks=total_chunks,
                        total_chunks=total_chunks,
                    )
                else:
                    stage_start_t = time.time()
                    done_count = sum(1 for c in chunks if c["diarization_done"] == 1)
                    for c in chunks:
                        self._check_control_flags(job_id)
                        cur_range = self._fmt_range(c["start_time"], c["end_time"])
                        turns = diarizer.diarize_chunk(Path(c["file_path"]), c["start_time"])
                        all_turns.extend(turns)
                        self.store.mark_chunk_flag(job_id, c["chunk_index"], "diarization_done", 1)
                        done_count += 1
                        self.store.update_stage(
                            job_id,
                            "speaker_diarization",
                            completed_chunks=done_count,
                            last_completed_range=cur_range,
                        )
                        self._emit_snapshot(
                            job_id,
                            completed_chunks=done_count,
                            total_chunks=total_chunks,
                            processed_duration=c["end_time"],
                            estimated_remaining=self._estimate_eta(done_count, total_chunks, time.time() - stage_start_t),
                            last_completed_chunk=cur_range,
                        )

                    diarizer.unload()
                    diarizer = None
                    segs = self.store.get_transcripts(job_id)
                    updated_segs, profiles = assign_speakers_to_segments(
                        job_id, segs, all_turns, self.config.ffmpeg_path, speech_wav, job_dir
                    )
                    for c_idx in {s.chunk_index for s in updated_segs}:
                        self.store.replace_chunk_transcripts(
                            job_id, c_idx, [s for s in updated_segs if s.chunk_index == c_idx]
                        )
                    self.store.upsert_speakers(job_id, profiles)
                    finish_stage(
                        "speaker_diarization",
                        f"Identified {len(profiles)} speaker(s)",
                        completed_chunks=total_chunks,
                        total_chunks=total_chunks,
                    )

            # Stage 8: Acoustic Analysis (Librosa)
            transcripts = self.store.get_transcripts(job_id)
            if not cfg.enable_acoustics:
                skip_stage("acoustic_analysis", "Acoustic analysis disabled in settings")
            elif not is_done("acoustic_analysis"):
                begin_stage(
                    "acoustic_analysis",
                    "Analyzing RMS intensity, dynamic range, pitch & vocal energy",
                    total_chunks=total_chunks,
                )
                analyzer = AcousticAnalyzer()
                done_count = sum(1 for c in chunks if c["acoustics_done"] == 1)
                for c in chunks:
                    self._check_control_flags(job_id)
                    if c["acoustics_done"] == 1:
                        continue
                    cur_range = self._fmt_range(c["start_time"], c["end_time"])
                    chunk_segs = [s for s in transcripts if s.chunk_index == c["chunk_index"]]
                    metrics = analyzer.analyze_chunk(
                        Path(c["file_path"]),
                        c["chunk_index"],
                        c["start_time"],
                        c["end_time"],
                        chunk_segs,
                        track_name="mix",
                    )
                    self.store.save_acoustic_metrics(job_id, metrics)
                    self.store.mark_chunk_flag(job_id, c["chunk_index"], "acoustics_done", 1)
                    done_count += 1
                    self.store.update_stage(
                        job_id,
                        "acoustic_analysis",
                        completed_chunks=done_count,
                        last_completed_range=cur_range,
                    )
                    if done_count % 3 == 0 or done_count == total_chunks:
                        self._emit_snapshot(
                            job_id,
                            completed_chunks=done_count,
                            total_chunks=total_chunks,
                            processed_duration=c["end_time"],
                            last_completed_chunk=cur_range,
                        )
                finish_stage(
                    "acoustic_analysis",
                    f"Analyzed acoustics for {total_chunks} chunks",
                    completed_chunks=total_chunks,
                    total_chunks=total_chunks,
                )

            # Stage 9: Audio Event Classification (YAMNet)
            acoustics_list = self.store.get_acoustic_metrics(job_id)
            ac_by_chunk = {a.chunk_index: a for a in acoustics_list}
            if not cfg.enable_audio_events:
                skip_stage("audio_events", "Audio event classification disabled in settings")
            elif not is_done("audio_events"):
                begin_stage(
                    "audio_events",
                    "Classifying sound events (laughter, screams, impacts, silence)",
                    total_chunks=total_chunks,
                )
                classifier = AudioEventClassifier(self.config.models_cache_dir)
                done_count = sum(1 for c in chunks if c["events_done"] == 1)
                for c in chunks:
                    self._check_control_flags(job_id)
                    if c["events_done"] == 1:
                        continue
                    cur_range = self._fmt_range(c["start_time"], c["end_time"])
                    evs = classifier.classify_chunk(
                        job_id,
                        c["chunk_index"],
                        Path(c["file_path"]),
                        c["start_time"],
                        c["end_time"],
                        acoustics=ac_by_chunk.get(c["chunk_index"]),
                        track_name="mix",
                    )
                    self.store.replace_chunk_audio_events(job_id, c["chunk_index"], evs)
                    self.store.mark_chunk_flag(job_id, c["chunk_index"], "events_done", 1)
                    done_count += 1
                    self.store.update_stage(
                        job_id,
                        "audio_events",
                        completed_chunks=done_count,
                        last_completed_range=cur_range,
                    )
                    if done_count % 3 == 0 or done_count == total_chunks:
                        self._emit_snapshot(
                            job_id,
                            completed_chunks=done_count,
                            total_chunks=total_chunks,
                            processed_duration=c["end_time"],
                            last_completed_chunk=cur_range,
                        )
                finish_stage(
                    "audio_events",
                    f"Audio event classification complete ({classifier.backend_name})",
                    completed_chunks=total_chunks,
                    total_chunks=total_chunks,
                )

            # Stage 10: Combining transcript segments & building analysis windows
            audio_events = self.store.get_audio_events(job_id)
            speakers = self.store.get_speakers(job_id)
            if not is_done("combining_segments"):
                begin_stage("combining_segments", "Deduplicating overlapping chunks & aligning context windows")
                if cfg.enable_embeddings:
                    ollama_emb = OllamaClient(
                        base_url=cfg.ollama_base_url, local_only_mode=cfg.local_only_mode
                    )
                    index_job_transcripts(
                        self.store, job_id, ollama_emb, cfg.embedding_model
                    )
                finish_stage("combining_segments", f"Combined {len(transcripts)} transcript segments")

            windows = build_analysis_windows(
                transcripts, acoustics_list, audio_events, speakers, total_duration
            )
            total_windows = max(1, len(windows))

            # Stage 11: Understanding conversation context (Ollama + Qwen)
            ollama = OllamaClient(
                base_url=cfg.ollama_base_url, local_only_mode=cfg.local_only_mode
            )
            loaded_ollama = ollama
            avail_ram_gb = psutil.virtual_memory().available / (1024 ** 3)
            # Memory-aware model selection: qwen3.5:35b-a3b needs ~24 GB combined GPU+RAM;
            # fall back to secondary model (qwen3:14b, 9.3 GB) when free RAM < 18 GB to prevent OOM
            if cfg.use_secondary_model:
                chosen_model = cfg.secondary_model
            elif "35b" in cfg.primary_model.lower() and avail_ram_gb < 18.0 and ollama.has_model(cfg.secondary_model):
                chosen_model = cfg.secondary_model
            else:
                chosen_model = cfg.primary_model

            model_name = ollama.resolve_model(chosen_model, cfg.secondary_model)
            loaded_ollama_model = model_name
            discovery = HighlightDiscoveryEngine(ollama)

            existing_windows = {w["window_id"]: w for w in self.store.get_llm_windows(job_id)}
            if not is_done("conversation_context"):
                begin_stage(
                    "conversation_context",
                    f"Reasoning over conversation windows with {model_name}",
                    total_chunks=total_windows,
                )
                done_w = len(existing_windows)
                for w in windows:
                    self._check_control_flags(job_id)
                    wid = w["window_id"]
                    if wid in existing_windows:
                        continue
                    cur_range = self._fmt_range(w["start"], w["end"])
                    op = f"Analyzing context window {wid} ({cur_range}) via {model_name}"
                    self.store.update_job(job_id, current_operation=op, elapsed_seconds=elapsed_now())
                    self.store.update_stage(
                        job_id,
                        "conversation_context",
                        current_range=cur_range,
                        current_operation=op,
                    )
                    try:
                        obs = discovery.analyze_window(model_name, w, job.get("user_prompt"))
                    except Exception as win_exc:
                        if model_name != cfg.secondary_model and ollama.has_model(cfg.secondary_model):
                            ollama.unload_model(model_name)
                            model_name = cfg.secondary_model
                            loaded_ollama_model = model_name
                            self.store.update_stage(
                                job_id,
                                "conversation_context",
                                current_operation=f"Switched to {model_name} due to primary model error/memory pressure ({win_exc})",
                            )
                            obs = discovery.analyze_window(model_name, w, job.get("user_prompt"))
                        else:
                            raise
                    self.store.save_llm_window(job_id, wid, w["start"], w["end"], obs)
                    done_w += 1
                    self.store.update_stage(
                        job_id,
                        "conversation_context",
                        completed_chunks=done_w,
                        last_completed_range=cur_range,
                    )
                    self._emit_snapshot(
                        job_id,
                        completed_chunks=done_w,
                        total_chunks=total_windows,
                        processed_duration=w["end"],
                        last_completed_chunk=cur_range,
                        current_chunk=cur_range,
                    )
                finish_stage(
                    "conversation_context",
                    f"Analyzed {len(windows)} contextual windows with {model_name}",
                    completed_chunks=len(windows),
                    total_chunks=len(windows),
                )

            window_obs = self.store.get_llm_windows(job_id)

            # Stage 12: Applying user context prompt
            prompt_moments: List[Dict[str, Any]] = []
            user_prompt = (job.get("user_prompt") or "").strip()
            if not user_prompt:
                skip_stage("user_context_prompt", "No optional user context prompt supplied")
            elif not is_done("user_context_prompt"):
                begin_stage(
                    "user_context_prompt",
                    f"Applying user prompt guidance with {model_name}",
                )
                prompt_moments = discovery.apply_user_prompt_context(
                    model_name, user_prompt, window_obs, transcripts, acoustics_list, audio_events
                )
                finish_stage(
                    "user_context_prompt",
                    f"Synthesized {len(prompt_moments)} prompt-guided leads",
                )

            # Stage 13: Discovering candidate highlights
            if not is_done("discovering_highlights"):
                begin_stage("discovering_highlights", "Constructing highlight segments and snapping sentence boundaries")
                candidates = discovery.synthesize_and_rank_candidates(
                    job_id=job_id,
                    window_observations=window_obs,
                    prompt_moments=prompt_moments,
                    transcripts=transcripts,
                    acoustics=acoustics_list,
                    events=audio_events,
                    speakers=speakers,
                    total_duration=total_duration,
                    cfg=cfg,
                    user_prompt=user_prompt,
                )
                self.store.replace_candidates(job_id, candidates)
                finish_stage(
                    "discovering_highlights",
                    f"Discovered {len(candidates)} candidate highlights",
                )

            # Stage 14: Ranking candidates
            if not is_done("ranking_candidates"):
                begin_stage("ranking_candidates", "Ranking & deduplicating candidates by multi-factor score")
                ranked = self.store.get_candidates(job_id)
                finish_stage("ranking_candidates", f"Ranked top {len(ranked)} highlight candidates")

            # Stage 15: Finalizing recommendations
            if not is_done("finalizing"):
                begin_stage("finalizing", "Unloading LLM VRAM & finalizing recommendations")
                ollama.unload_model(model_name)
                finish_stage("finalizing", "Analysis complete and ready for review")

            final_cands = self.store.get_candidates(job_id)
            self.store.update_job(
                job_id,
                status="completed",
                current_stage="finalizing",
                overall_progress=100,
                current_operation=f"Completed — {len(final_cands)} highlight candidate(s) discovered",
                elapsed_seconds=elapsed_now(),
            )
            self._emit_snapshot(
                job_id,
                completed_chunks=total_chunks,
                total_chunks=total_chunks,
                processed_duration=total_duration,
            )

        except JobPausedException as exc:
            self.store.update_job(
                job_id,
                status="paused",
                current_operation=str(exc),
                elapsed_seconds=elapsed_now(),
            )
            self._emit_snapshot(job_id)
        except JobCancelledException as exc:
            self.store.update_job(
                job_id,
                status="cancelled",
                current_operation=str(exc),
                elapsed_seconds=elapsed_now(),
            )
            self._emit_snapshot(job_id)
        except Exception as exc:
            cur_st = (self.store.get_job(job_id) or {}).get("current_stage", "initializing")
            self.store.update_stage(job_id, cur_st, status="failed", error=str(exc))
            self.store.update_job(
                job_id,
                status="failed",
                current_operation=f"Failed at {STAGE_LABELS.get(cur_st, cur_st)}: {exc}",
                error=str(exc),
                elapsed_seconds=elapsed_now(),
            )
            self._emit_snapshot(job_id)
        finally:
            if vad_proc:
                vad_proc.unload()
            if whisper_proc:
                whisper_proc.unload()
            if diarizer:
                diarizer.unload()
            if loaded_ollama and loaded_ollama_model:
                loaded_ollama.unload_model(loaded_ollama_model)

    @staticmethod
    def _estimate_eta(
        completed: int, total: int, elapsed_stage_seconds: float
    ) -> Optional[float]:
        """Return measured ETA only when sufficient throughput data exists."""
        if completed < 2 or total <= completed or elapsed_stage_seconds < 1.0:
            return None
        rate = completed / elapsed_stage_seconds
        if rate <= 0:
            return None
        return round((total - completed) / rate, 1)
