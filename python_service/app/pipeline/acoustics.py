from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import List

import numpy as np
import soundfile as sf

from ..models import AcousticChunkMetrics, TranscriptSegment


class AcousticAnalyzer:
    """
    Extracts acoustic intensity & vocal behavior features via Librosa (with NumPy/SciPy fallback):
    - RMS energy, peak amplitude, dB peak, dynamic range
    - Sudden intensity increases/decreases & spike timestamps
    - Pitch variation (F0) & speaking rate
    - Vocal behavior tags (screaming, shouting, excited, laughter-like modulation, quiet)
    """

    @staticmethod
    def has_librosa() -> bool:
        return importlib.util.find_spec("librosa") is not None

    def analyze_chunk(
        self,
        wav_path: Path,
        chunk_index: int,
        chunk_start_offset: float,
        chunk_end_offset: float,
        transcript_segments: List[TranscriptSegment],
        track_name: str = "mix",
    ) -> AcousticChunkMetrics:
        audio, sr = sf.read(str(wav_path), dtype="float32")
        if audio.ndim > 1:
            audio = np.mean(audio, axis=1)

        if len(audio) < max(512, int(0.1 * sr)):
            return AcousticChunkMetrics(
                chunk_index=chunk_index,
                start=chunk_start_offset,
                end=chunk_end_offset,
                track_name=track_name,
            )

        # Frame-level RMS over 100ms windows (50ms hop)
        frame_len = int(0.1 * sr)
        hop_len = int(0.05 * sr)
        if self.has_librosa():
            import librosa

            rms = librosa.feature.rms(y=audio, frame_length=frame_len, hop_length=hop_len)[0]
        else:
            rms_list = [
                float(np.sqrt(np.mean(audio[i : i + frame_len] ** 2) + 1e-12))
                for i in range(0, max(1, len(audio) - frame_len + 1), hop_len)
            ]
            rms = np.array(rms_list, dtype=np.float32)

        rms_mean = float(np.mean(rms))
        rms_peak = float(np.max(rms))
        peak_amp = float(np.max(np.abs(audio)))
        db_peak = float(20.0 * np.log10(max(peak_amp, 1e-6)))

        db_frames = 20.0 * np.log10(np.maximum(rms, 1e-6))
        p95 = float(np.percentile(db_frames, 95))
        p10 = float(np.percentile(db_frames, 10))
        dynamic_range_db = max(0.0, p95 - p10)

        # Sudden intensity jump detection (delta between adjacent 0.5s windows)
        step_half_sec = max(1, int(0.5 / 0.05))
        spike_timestamps: List[float] = []
        max_delta = 0.0
        if len(db_frames) > step_half_sec * 2:
            for i in range(step_half_sec, len(db_frames)):
                prev_win = float(np.mean(db_frames[i - step_half_sec : i]))
                curr_val = float(db_frames[i])
                delta = curr_val - prev_win
                if delta > max_delta:
                    max_delta = delta
                if delta >= 10.0 and curr_val > -36.0:
                    ts = round(chunk_start_offset + i * 0.05, 2)
                    if not spike_timestamps or (ts - spike_timestamps[-1]) >= 1.5:
                        spike_timestamps.append(ts)

        sudden_spike_score = min(1.0, max(0.0, max_delta / 24.0))

        # Pitch variation (F0) on voiced segments
        pitch_mean_hz = 0.0
        pitch_std_hz = 0.0
        if self.has_librosa():
            try:
                import librosa

                f0 = librosa.yin(
                    audio,
                    fmin=65.0,
                    fmax=600.0,
                    sr=sr,
                    frame_length=2048,
                    hop_length=512,
                )
                # Filter out boundary unvoiced estimates
                voiced = f0[(f0 > 75.0) & (f0 < 580.0)]
                if len(voiced) >= 5:
                    pitch_mean_hz = float(np.median(voiced))
                    pitch_std_hz = float(np.std(voiced))
            except Exception:
                pass

        # Speaking rate (words per second inside this chunk)
        chunk_words = sum(
            len(seg.text.split())
            for seg in transcript_segments
            if seg.end >= chunk_start_offset and seg.start <= chunk_end_offset
        )
        speech_dur = sum(
            max(0.1, min(seg.end, chunk_end_offset) - max(seg.start, chunk_start_offset))
            for seg in transcript_segments
            if seg.end >= chunk_start_offset and seg.start <= chunk_end_offset
        )
        speaking_rate_wps = round(chunk_words / max(1.0, speech_dur), 2) if chunk_words > 0 else 0.0

        # Vocal behavior classification (feeds LLM context, never sole decision)
        if db_peak > -4.0 and (pitch_mean_hz > 260.0 or sudden_spike_score > 0.65):
            vocal_label = "screaming_or_loud_reaction"
        elif db_peak > -8.0 and (rms_peak > rms_mean * 3.0 or pitch_std_hz > 65.0):
            vocal_label = "excited_shouting_or_laughter"
        elif pitch_std_hz > 55.0 and speaking_rate_wps >= 2.2:
            vocal_label = "animated_conversation"
        elif rms_mean < 0.005:
            vocal_label = "quiet_or_silence"
        else:
            vocal_label = "normal"

        return AcousticChunkMetrics(
            chunk_index=chunk_index,
            start=chunk_start_offset,
            end=chunk_end_offset,
            track_name=track_name,
            rms_mean=round(rms_mean, 5),
            rms_peak=round(rms_peak, 5),
            db_peak=round(db_peak, 2),
            dynamic_range_db=round(dynamic_range_db, 2),
            sudden_spike_score=round(sudden_spike_score, 3),
            pitch_mean_hz=round(pitch_mean_hz, 1),
            pitch_std_hz=round(pitch_std_hz, 1),
            speaking_rate_wps=speaking_rate_wps,
            vocal_intensity_label=vocal_label,
            spike_timestamps=spike_timestamps[:10],
        )
