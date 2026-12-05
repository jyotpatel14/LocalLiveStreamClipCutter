from __future__ import annotations

import gc
import importlib.util
import os
import subprocess
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from ..models import SpeakerProfile, TranscriptSegment


class SpeakerDiarizer:
    """
    Local speaker diarization powered by pyannote.audio.
    Uses locally cached HuggingFace model weights (one-time setup required).
    """

    def __init__(
        self,
        model_id: str = "pyannote/speaker-diarization-3.1",
        hf_token: Optional[str] = None,
    ) -> None:
        self.model_id = model_id
        self.hf_token = hf_token or os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN")
        self._pipeline = None
        self.status_reason: Optional[str] = None

    @staticmethod
    def is_available() -> bool:
        try:
            return (
                importlib.util.find_spec("pyannote") is not None
                and importlib.util.find_spec("pyannote.audio") is not None
                and importlib.util.find_spec("torch") is not None
            )
        except ModuleNotFoundError:
            return False

    def load(self) -> bool:
        if self._pipeline is not None:
            return True
        if not self.is_available():
            self.status_reason = (
                "pyannote.audio is not installed. Run python_service/scripts/setup_models.py."
            )
            return False

        try:
            import torch
            from pyannote.audio import Pipeline

            # Strictly offline during runtime analysis; initial download is via setup_models.py
            try:
                self._pipeline = Pipeline.from_pretrained(
                    self.model_id,
                    token=self.hf_token,
                    local_files_only=True,
                )
            except TypeError:
                self._pipeline = Pipeline.from_pretrained(
                    self.model_id,
                    use_auth_token=self.hf_token,
                    local_files_only=True,
                )

            if torch.cuda.is_available():
                self._pipeline.to(torch.device("cuda"))
            self.status_reason = None
            return True
        except Exception as exc:
            self.status_reason = f"Failed to load pyannote pipeline: {exc}"
            return False

    def unload(self) -> None:
        if self._pipeline is not None:
            del self._pipeline
            self._pipeline = None
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

    def diarize_chunk(
        self, wav_path: Path, chunk_start_offset: float
    ) -> List[Dict[str, object]]:
        if not self.load() or self._pipeline is None:
            return []

        diarization = self._pipeline(str(wav_path))
        turns: List[Dict[str, object]] = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            abs_start = round(chunk_start_offset + float(turn.start), 3)
            abs_end = round(chunk_start_offset + float(turn.end), 3)
            if abs_end - abs_start >= 0.2:
                turns.append(
                    {
                        "start": abs_start,
                        "end": abs_end,
                        "speaker": str(speaker),
                    }
                )
        return turns


def assign_speakers_to_segments(
    job_id: str,
    segments: List[TranscriptSegment],
    turns: List[Dict[str, object]],
    ffmpeg_path: str,
    speech_wav: Path,
    job_dir: Path,
) -> Tuple[List[TranscriptSegment], List[SpeakerProfile]]:
    """
    Align diarization speaker turns to transcript segments by max temporal overlap.
    Never assumes the loudest speaker is the streamer.
    Extracts short replayable WAV snippets for each detected speaker.
    """
    speaker_map: Dict[str, str] = {}
    next_idx = 1

    def normalize_speaker_id(raw_label: str) -> str:
        nonlocal next_idx
        if raw_label not in speaker_map:
            speaker_map[raw_label] = f"speaker_{next_idx}"
            next_idx += 1
        return speaker_map[raw_label]

    for seg in segments:
        if not turns:
            seg.speakerId = seg.speakerId or "speaker_1"
            continue

        best_speaker: Optional[str] = None
        best_overlap = 0.0
        for t in turns:
            t_start = float(t["start"])
            t_end = float(t["end"])
            overlap = min(seg.end, t_end) - max(seg.start, t_start)
            if overlap > best_overlap:
                best_overlap = overlap
                best_speaker = str(t["speaker"])

        if best_speaker:
            seg.speakerId = normalize_speaker_id(best_speaker)
        else:
            seg.speakerId = normalize_speaker_id("SPEAKER_00")

    # Build speaker stats + representative sample slices
    stats: Dict[str, Dict[str, object]] = {}
    for seg in segments:
        sid = seg.speakerId
        dur = max(0.0, seg.end - seg.start)
        if sid not in stats:
            stats[sid] = {
                "duration": 0.0,
                "count": 0,
                "best_seg": seg,
                "best_seg_dur": dur,
            }
        stats[sid]["duration"] = float(stats[sid]["duration"]) + dur
        stats[sid]["count"] = int(stats[sid]["count"]) + 1
        if 2.0 <= dur <= 12.0 and dur > float(stats[sid]["best_seg_dur"]):
            stats[sid]["best_seg"] = seg
            stats[sid]["best_seg_dur"] = dur

    samples_dir = job_dir / "speaker_samples"
    samples_dir.mkdir(parents=True, exist_ok=True)

    profiles: List[SpeakerProfile] = []
    for idx, (sid, info) in enumerate(
        sorted(stats.items(), key=lambda kv: float(kv[1]["duration"]), reverse=True),
        start=1,
    ):
        best_seg: TranscriptSegment = info["best_seg"]  # type: ignore[assignment]
        sample_path = samples_dir / f"{sid}.wav"
        sample_dur = min(8.0, max(1.0, best_seg.end - best_seg.start))

        if speech_wav.exists() and (not sample_path.exists() or sample_path.stat().st_size == 0):
            cmd = [
                ffmpeg_path,
                "-hide_banner",
                "-y",
                "-ss",
                f"{best_seg.start:.3f}",
                "-t",
                f"{sample_dur:.3f}",
                "-i",
                str(speech_wav),
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                str(sample_path),
            ]
            subprocess.run(cmd, capture_output=True, text=True, check=False)

        profiles.append(
            SpeakerProfile(
                id=sid,
                job_id=job_id,
                speaker_label=f"Speaker {idx}",
                display_name=f"Speaker {idx}",
                total_duration_seconds=round(float(info["duration"]), 2),
                segment_count=int(info["count"]),
                sample_audio_path=str(sample_path) if sample_path.exists() else None,
                sample_start=best_seg.start,
                sample_end=round(best_seg.start + sample_dur, 3),
            )
        )

    return segments, profiles


def cluster_speakers_locally(
    speech_wav: Path,
    segments: List[TranscriptSegment],
    min_speakers: int = 2,
    max_speakers: int = 8,
) -> List[Dict[str, object]]:
    """
    100% local, zero-token speaker diarization fallback using Librosa MFCC + spectral
    voice embeddings and scikit-learn AgglomerativeClustering (auto-selecting the
    optimal speaker count via silhouette score).
    Used automatically when pyannote/speaker-diarization-3.1 gated weights are not cached.
    """
    if not segments or not speech_wav.exists():
        return []

    try:
        import librosa
        import numpy as np
        import soundfile as sf
        from sklearn.cluster import AgglomerativeClustering
        from sklearn.metrics import silhouette_score
        from sklearn.preprocessing import normalize
    except Exception:
        return []

    audio, sr = sf.read(str(speech_wav), dtype="float32")
    if audio.ndim > 1:
        audio = np.mean(audio, axis=1)

    valid_segs: List[TranscriptSegment] = []
    embeddings: List[np.ndarray] = []

    for seg in segments:
        dur = seg.end - seg.start
        if dur < 0.6:
            continue
        i0 = max(0, int(seg.start * sr))
        i1 = min(len(audio), int(seg.end * sr))
        clip = audio[i0:i1]
        if len(clip) < int(0.5 * sr):
            continue
        # Extract speaker timbre features (MFCC + delta + spectral centroid/rolloff)
        mfcc = librosa.feature.mfcc(y=clip, sr=sr, n_mfcc=20)
        delta = librosa.feature.delta(mfcc)
        feat = np.concatenate(
            [
                np.mean(mfcc, axis=1),
                np.std(mfcc, axis=1),
                np.mean(delta, axis=1),
            ]
        )
        if np.all(np.isfinite(feat)):
            valid_segs.append(seg)
            embeddings.append(feat)

    if len(embeddings) < 4:
        return [
            {"start": seg.start, "end": seg.end, "speaker": "SPEAKER_00"}
            for seg in segments
        ]

    X = normalize(np.vstack(embeddings))
    upper_k = min(max_speakers, max(2, len(X) // 4))
    best_k = 2
    best_score = -1.0
    best_labels = None

    for k in range(min(min_speakers, upper_k), upper_k + 1):
        try:
            model = AgglomerativeClustering(n_clusters=k, metric="cosine", linkage="average")
            labels = model.fit_predict(X)
            if len(set(labels)) < 2:
                continue
            sc = float(silhouette_score(X, labels, metric="cosine"))
            if sc > best_score:
                best_score = sc
                best_k = k
                best_labels = labels
        except Exception:
            continue

    if best_labels is None:
        return [
            {"start": seg.start, "end": seg.end, "speaker": "SPEAKER_00"}
            for seg in segments
        ]

    turns: List[Dict[str, object]] = []
    for seg, lbl in zip(valid_segs, best_labels):
        turns.append(
            {
                "start": seg.start,
                "end": seg.end,
                "speaker": f"SPEAKER_{int(lbl):02d}",
            }
        )
    return turns
