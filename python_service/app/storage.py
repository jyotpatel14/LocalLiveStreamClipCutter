from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import STAGE_LABELS, STAGE_ORDER
from .models import (
    AcousticChunkMetrics,
    AudioEventRecord,
    CreateAnalysisJobRequest,
    HighlightCandidate,
    SpeakerProfile,
    StageProgressInfo,
    TranscriptSegment,
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class JobStore:
    """Thread-safe SQLite checkpoint store for resumable local AI analysis jobs."""

    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    job_id TEXT PRIMARY KEY,
                    video_id TEXT NOT NULL,
                    video_url TEXT NOT NULL,
                    title TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    duration_seconds REAL NOT NULL DEFAULT 0,
                    local_media_path TEXT,
                    user_prompt TEXT,
                    config_json TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'queued',
                    current_stage TEXT NOT NULL DEFAULT 'initializing',
                    overall_progress INTEGER NOT NULL DEFAULT 0,
                    current_operation TEXT NOT NULL DEFAULT '',
                    elapsed_seconds REAL NOT NULL DEFAULT 0,
                    error TEXT,
                    audio_tracks_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS stage_states (
                    job_id TEXT NOT NULL,
                    stage_id TEXT NOT NULL,
                    label TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    completed_chunks INTEGER NOT NULL DEFAULT 0,
                    total_chunks INTEGER NOT NULL DEFAULT 0,
                    failed_chunks INTEGER NOT NULL DEFAULT 0,
                    last_completed_range TEXT,
                    current_range TEXT,
                    current_operation TEXT NOT NULL DEFAULT '',
                    started_at TEXT,
                    completed_at TEXT,
                    error TEXT,
                    PRIMARY KEY (job_id, stage_id)
                );

                CREATE TABLE IF NOT EXISTS audio_chunks (
                    job_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    duration REAL NOT NULL,
                    file_path TEXT NOT NULL,
                    vad_done INTEGER NOT NULL DEFAULT 0,
                    asr_done INTEGER NOT NULL DEFAULT 0,
                    diarization_done INTEGER NOT NULL DEFAULT 0,
                    acoustics_done INTEGER NOT NULL DEFAULT 0,
                    events_done INTEGER NOT NULL DEFAULT 0,
                    vad_segments_json TEXT,
                    error TEXT,
                    PRIMARY KEY (job_id, chunk_index)
                );

                CREATE TABLE IF NOT EXISTS transcript_segments (
                    id TEXT PRIMARY KEY,
                    job_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    text TEXT NOT NULL,
                    language TEXT NOT NULL,
                    speaker_id TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    words_json TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_transcript_job_time
                    ON transcript_segments(job_id, start_time);

                CREATE TABLE IF NOT EXISTS speakers (
                    id TEXT NOT NULL,
                    job_id TEXT NOT NULL,
                    speaker_label TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    total_duration_seconds REAL NOT NULL DEFAULT 0,
                    segment_count INTEGER NOT NULL DEFAULT 0,
                    sample_audio_path TEXT,
                    sample_start REAL,
                    sample_end REAL,
                    PRIMARY KEY (job_id, id)
                );

                CREATE TABLE IF NOT EXISTS acoustic_metrics (
                    job_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    track_name TEXT NOT NULL DEFAULT 'mix',
                    metrics_json TEXT NOT NULL,
                    PRIMARY KEY (job_id, chunk_index, track_name)
                );

                CREATE TABLE IF NOT EXISTS audio_events (
                    id TEXT PRIMARY KEY,
                    job_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    event_type TEXT NOT NULL,
                    raw_label TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    track_name TEXT NOT NULL DEFAULT 'mix'
                );
                CREATE INDEX IF NOT EXISTS idx_audio_events_job_time
                    ON audio_events(job_id, start_time);

                CREATE TABLE IF NOT EXISTS llm_windows (
                    job_id TEXT NOT NULL,
                    window_id TEXT NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    observation_json TEXT NOT NULL,
                    PRIMARY KEY (job_id, window_id)
                );

                CREATE TABLE IF NOT EXISTS highlight_candidates (
                    id TEXT PRIMARY KEY,
                    job_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    duration REAL NOT NULL,
                    score INTEGER NOT NULL,
                    category TEXT NOT NULL,
                    languages_json TEXT NOT NULL,
                    speakers_json TEXT NOT NULL,
                    transcript_excerpt TEXT NOT NULL,
                    what_happened TEXT NOT NULL,
                    why_detected TEXT NOT NULL,
                    what_speakers_said TEXT NOT NULL,
                    audio_events_summary TEXT NOT NULL,
                    why_interesting TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    prompt_relevance REAL NOT NULL,
                    source_window_ids_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_candidates_job_score
                    ON highlight_candidates(job_id, score DESC);

                CREATE TABLE IF NOT EXISTS transcript_embeddings (
                    job_id TEXT NOT NULL,
                    segment_id TEXT NOT NULL,
                    model TEXT NOT NULL,
                    vector_json TEXT NOT NULL,
                    PRIMARY KEY (job_id, segment_id)
                );
                """
            )

    def create_job(self, req: CreateAnalysisJobRequest) -> Dict[str, Any]:
        now = utc_now()
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM jobs WHERE job_id = ?", (req.job_id,)
            ).fetchone()
            if existing:
                return dict(existing)

            conn.execute(
                """
                INSERT INTO jobs (
                    job_id, video_id, video_url, title, channel, duration_seconds,
                    local_media_path, user_prompt, config_json, status, current_stage,
                    overall_progress, current_operation, elapsed_seconds, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 'initializing', 0, 'Queued for analysis', 0, ?, ?)
                """,
                (
                    req.job_id,
                    req.video_id,
                    req.video_url,
                    req.title,
                    req.channel,
                    req.duration_seconds,
                    req.local_media_path,
                    req.user_prompt,
                    req.config.model_dump_json(),
                    now,
                    now,
                ),
            )
            for stage_id in STAGE_ORDER:
                conn.execute(
                    """
                    INSERT INTO stage_states (job_id, stage_id, label, status)
                    VALUES (?, ?, ?, 'pending')
                    """,
                    (req.job_id, stage_id, STAGE_LABELS[stage_id]),
                )
        return self.get_job(req.job_id) or {}

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
            return dict(row) if row else None

    def delete_job(self, job_id: str) -> None:
        with self._lock, self._connect() as conn:
            for tbl in (
                "jobs",
                "stage_states",
                "audio_chunks",
                "transcript_segments",
                "speakers",
                "acoustic_metrics",
                "audio_events",
                "llm_windows",
                "highlight_candidates",
                "transcript_embeddings",
            ):
                conn.execute(f"DELETE FROM {tbl} WHERE job_id = ?", (job_id,))

    def list_jobs(self) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT * FROM jobs ORDER BY created_at DESC").fetchall()
            return [dict(r) for r in rows]

    def update_job(self, job_id: str, **fields: Any) -> None:
        if not fields:
            return
        fields["updated_at"] = utc_now()
        cols = ", ".join(f"{k} = ?" for k in fields)
        vals = list(fields.values()) + [job_id]
        with self._lock, self._connect() as conn:
            conn.execute(f"UPDATE jobs SET {cols} WHERE job_id = ?", vals)

    def get_stages(self, job_id: str) -> List[StageProgressInfo]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM stage_states WHERE job_id = ?", (job_id,)
            ).fetchall()
        by_id = {r["stage_id"]: dict(r) for r in rows}
        result: List[StageProgressInfo] = []
        for stage_id in STAGE_ORDER:
            r = by_id.get(stage_id)
            if r:
                result.append(
                    StageProgressInfo(
                        id=r["stage_id"],
                        label=r["label"],
                        status=r["status"],
                        completed_chunks=r["completed_chunks"],
                        total_chunks=r["total_chunks"],
                        failed_chunks=r["failed_chunks"],
                        last_completed_range=r["last_completed_range"],
                        current_range=r["current_range"],
                        current_operation=r["current_operation"] or "",
                        started_at=r["started_at"],
                        completed_at=r["completed_at"],
                        error=r["error"],
                    )
                )
        return result

    def update_stage(self, job_id: str, stage_id: str, **fields: Any) -> None:
        if not fields:
            return
        cols = ", ".join(f"{k} = ?" for k in fields)
        vals = list(fields.values()) + [job_id, stage_id]
        with self._lock, self._connect() as conn:
            conn.execute(
                f"UPDATE stage_states SET {cols} WHERE job_id = ? AND stage_id = ?",
                vals,
            )

    def upsert_chunks(self, job_id: str, chunks: List[Dict[str, Any]]) -> None:
        with self._lock, self._connect() as conn:
            for c in chunks:
                conn.execute(
                    """
                    INSERT INTO audio_chunks (
                        job_id, chunk_index, start_time, end_time, duration, file_path
                    ) VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(job_id, chunk_index) DO UPDATE SET
                        start_time=excluded.start_time,
                        end_time=excluded.end_time,
                        duration=excluded.duration,
                        file_path=excluded.file_path
                    """,
                    (
                        job_id,
                        c["chunk_index"],
                        c["start_time"],
                        c["end_time"],
                        c["duration"],
                        c["file_path"],
                    ),
                )

    def get_chunks(self, job_id: str) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM audio_chunks WHERE job_id = ? ORDER BY chunk_index ASC",
                (job_id,),
            ).fetchall()
            return [dict(r) for r in rows]

    def mark_chunk_flag(
        self,
        job_id: str,
        chunk_index: int,
        flag: str,
        value: int = 1,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        updates = {flag: value}
        if extra:
            updates.update(extra)
        cols = ", ".join(f"{k} = ?" for k in updates)
        vals = list(updates.values()) + [job_id, chunk_index]
        with self._lock, self._connect() as conn:
            conn.execute(
                f"UPDATE audio_chunks SET {cols} WHERE job_id = ? AND chunk_index = ?",
                vals,
            )

    def replace_chunk_transcripts(
        self, job_id: str, chunk_index: int, segments: List[TranscriptSegment]
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "DELETE FROM transcript_segments WHERE job_id = ? AND chunk_index = ?",
                (job_id, chunk_index),
            )
            for seg in segments:
                conn.execute(
                    """
                    INSERT INTO transcript_segments (
                        id, job_id, chunk_index, start_time, end_time, text,
                        language, speaker_id, confidence, words_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        seg.id,
                        job_id,
                        chunk_index,
                        seg.start,
                        seg.end,
                        seg.text,
                        seg.language,
                        seg.speakerId,
                        seg.confidence,
                        json.dumps([w.model_dump() for w in seg.words]),
                    ),
                )

    def get_transcripts(self, job_id: str) -> List[TranscriptSegment]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM transcript_segments WHERE job_id = ? ORDER BY start_time ASC",
                (job_id,),
            ).fetchall()
        out: List[TranscriptSegment] = []
        for r in rows:
            words = json.loads(r["words_json"]) if r["words_json"] else []
            out.append(
                TranscriptSegment(
                    id=r["id"],
                    job_id=r["job_id"],
                    chunk_index=r["chunk_index"],
                    start=r["start_time"],
                    end=r["end_time"],
                    text=r["text"],
                    language=r["language"],
                    speakerId=r["speaker_id"],
                    confidence=r["confidence"],
                    words=words,
                )
            )
        return out

    def update_transcript_speaker(
        self, job_id: str, old_speaker_id: str, new_speaker_id: str
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE transcript_segments SET speaker_id = ? WHERE job_id = ? AND speaker_id = ?",
                (new_speaker_id, job_id, old_speaker_id),
            )

    def update_segment_speaker_by_range(
        self, job_id: str, segment_id: str, speaker_id: str
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE transcript_segments SET speaker_id = ? WHERE job_id = ? AND id = ?",
                (speaker_id, job_id, segment_id),
            )

    def upsert_speakers(self, job_id: str, speakers: List[SpeakerProfile]) -> None:
        with self._lock, self._connect() as conn:
            for sp in speakers:
                conn.execute(
                    """
                    INSERT INTO speakers (
                        id, job_id, speaker_label, display_name, total_duration_seconds,
                        segment_count, sample_audio_path, sample_start, sample_end
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(job_id, id) DO UPDATE SET
                        speaker_label=excluded.speaker_label,
                        total_duration_seconds=excluded.total_duration_seconds,
                        segment_count=excluded.segment_count,
                        sample_audio_path=COALESCE(excluded.sample_audio_path, speakers.sample_audio_path),
                        sample_start=COALESCE(excluded.sample_start, speakers.sample_start),
                        sample_end=COALESCE(excluded.sample_end, speakers.sample_end)
                    """,
                    (
                        sp.id,
                        job_id,
                        sp.speaker_label,
                        sp.display_name,
                        sp.total_duration_seconds,
                        sp.segment_count,
                        sp.sample_audio_path,
                        sp.sample_start,
                        sp.sample_end,
                    ),
                )

    def rename_speaker(self, job_id: str, speaker_id: str, display_name: str) -> Optional[SpeakerProfile]:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE speakers SET display_name = ? WHERE job_id = ? AND id = ?",
                (display_name, job_id, speaker_id),
            )
            row = conn.execute(
                "SELECT * FROM speakers WHERE job_id = ? AND id = ?",
                (job_id, speaker_id),
            ).fetchone()
        return SpeakerProfile(**dict(row)) if row else None

    def get_speakers(self, job_id: str) -> List[SpeakerProfile]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM speakers WHERE job_id = ? ORDER BY total_duration_seconds DESC",
                (job_id,),
            ).fetchall()
        return [SpeakerProfile(**dict(r)) for r in rows]

    def save_acoustic_metrics(
        self, job_id: str, metrics: AcousticChunkMetrics
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO acoustic_metrics (job_id, chunk_index, track_name, metrics_json)
                VALUES (?, ?, ?, ?)
                """,
                (job_id, metrics.chunk_index, metrics.track_name, metrics.model_dump_json()),
            )

    def get_acoustic_metrics(self, job_id: str) -> List[AcousticChunkMetrics]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT metrics_json FROM acoustic_metrics WHERE job_id = ? ORDER BY chunk_index ASC",
                (job_id,),
            ).fetchall()
        return [AcousticChunkMetrics.model_validate_json(r["metrics_json"]) for r in rows]

    def replace_chunk_audio_events(
        self, job_id: str, chunk_index: int, events: List[AudioEventRecord]
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "DELETE FROM audio_events WHERE job_id = ? AND chunk_index = ?",
                (job_id, chunk_index),
            )
            for ev in events:
                conn.execute(
                    """
                    INSERT INTO audio_events (
                        id, job_id, chunk_index, start_time, end_time,
                        event_type, raw_label, confidence, track_name
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ev.id,
                        job_id,
                        chunk_index,
                        ev.start,
                        ev.end,
                        ev.event_type,
                        ev.raw_label,
                        ev.confidence,
                        ev.track_name,
                    ),
                )

    def get_audio_events(self, job_id: str) -> List[AudioEventRecord]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM audio_events WHERE job_id = ? ORDER BY start_time ASC",
                (job_id,),
            ).fetchall()
        return [
            AudioEventRecord(
                id=r["id"],
                job_id=r["job_id"],
                chunk_index=r["chunk_index"],
                start=r["start_time"],
                end=r["end_time"],
                event_type=r["event_type"],
                raw_label=r["raw_label"],
                confidence=r["confidence"],
                track_name=r["track_name"],
            )
            for r in rows
        ]

    def save_llm_window(
        self,
        job_id: str,
        window_id: str,
        start_time: float,
        end_time: float,
        observation: Dict[str, Any],
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO llm_windows (job_id, window_id, start_time, end_time, observation_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (job_id, window_id, start_time, end_time, json.dumps(observation)),
            )

    def get_llm_windows(self, job_id: str) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM llm_windows WHERE job_id = ? ORDER BY start_time ASC",
                (job_id,),
            ).fetchall()
        return [
            {
                "window_id": r["window_id"],
                "start_time": r["start_time"],
                "end_time": r["end_time"],
                "observation": json.loads(r["observation_json"]),
            }
            for r in rows
        ]

    def replace_candidates(
        self, job_id: str, candidates: List[HighlightCandidate]
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "DELETE FROM highlight_candidates WHERE job_id = ?", (job_id,)
            )
            for c in candidates:
                conn.execute(
                    """
                    INSERT INTO highlight_candidates (
                        id, job_id, title, start_time, end_time, duration, score,
                        category, languages_json, speakers_json, transcript_excerpt,
                        what_happened, why_detected, what_speakers_said,
                        audio_events_summary, why_interesting, confidence,
                        prompt_relevance, source_window_ids_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        c.id,
                        job_id,
                        c.title,
                        c.start,
                        c.end,
                        c.duration,
                        c.score,
                        c.category,
                        json.dumps(c.languages),
                        json.dumps(c.speakers),
                        c.transcript_excerpt,
                        c.what_happened,
                        c.why_detected,
                        c.what_speakers_said,
                        c.audio_events_summary,
                        c.why_interesting,
                        c.confidence,
                        c.prompt_relevance,
                        json.dumps(c.source_window_ids),
                    ),
                )

    def get_candidates(self, job_id: str) -> List[HighlightCandidate]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM highlight_candidates WHERE job_id = ? ORDER BY score DESC, start_time ASC",
                (job_id,),
            ).fetchall()
        return [
            HighlightCandidate(
                id=r["id"],
                job_id=r["job_id"],
                title=r["title"],
                start=r["start_time"],
                end=r["end_time"],
                duration=r["duration"],
                score=r["score"],
                category=r["category"],
                languages=json.loads(r["languages_json"]),
                speakers=json.loads(r["speakers_json"]),
                transcript_excerpt=r["transcript_excerpt"],
                what_happened=r["what_happened"],
                why_detected=r["why_detected"],
                what_speakers_said=r["what_speakers_said"],
                audio_events_summary=r["audio_events_summary"],
                why_interesting=r["why_interesting"],
                confidence=r["confidence"],
                prompt_relevance=r["prompt_relevance"],
                source_window_ids=json.loads(r["source_window_ids_json"]),
            )
            for r in rows
        ]

    def save_embedding(
        self, job_id: str, segment_id: str, model: str, vector: List[float]
    ) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO transcript_embeddings (job_id, segment_id, model, vector_json)
                VALUES (?, ?, ?, ?)
                """,
                (job_id, segment_id, model, json.dumps(vector)),
            )

    def get_embeddings(self, job_id: str) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT segment_id, model, vector_json FROM transcript_embeddings WHERE job_id = ?",
                (job_id,),
            ).fetchall()
        return [
            {
                "segment_id": r["segment_id"],
                "model": r["model"],
                "vector": json.loads(r["vector_json"]),
            }
            for r in rows
        ]
