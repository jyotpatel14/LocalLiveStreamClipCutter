from __future__ import annotations

import gc
import importlib.util
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import soundfile as sf


class SileroVadProcessor:
    """
    Local Voice Activity Detection using Silero VAD when available,
    with an explicit deterministic energy+ZCR fallback when weights are not yet installed.
    """

    def __init__(self) -> None:
        self._model = None
        self._get_speech_timestamps = None
        self.backend_name = "uninitialized"

    def is_silero_installed(self) -> bool:
        return (
            importlib.util.find_spec("silero_vad") is not None
            and importlib.util.find_spec("torch") is not None
        )

    def load(self) -> None:
        if self._model is not None:
            return
        if self.is_silero_installed():
            try:
                from silero_vad import get_speech_timestamps, load_silero_vad

                self._model = load_silero_vad(onnx=True)
                self._get_speech_timestamps = get_speech_timestamps
                self.backend_name = "silero-vad-onnx"
                return
            except Exception:
                try:
                    from silero_vad import get_speech_timestamps, load_silero_vad

                    self._model = load_silero_vad(onnx=False)
                    self._get_speech_timestamps = get_speech_timestamps
                    self.backend_name = "silero-vad-torch"
                    return
                except Exception:
                    pass
        self.backend_name = "energy-vad-fallback"

    def unload(self) -> None:
        self._model = None
        self._get_speech_timestamps = None
        gc.collect()

    def detect_speech_segments(
        self,
        wav_path: Path,
        chunk_start_offset: float = 0.0,
        threshold: float = 0.45,
    ) -> Tuple[List[Dict[str, float]], str]:
        self.load()
        audio, sr = sf.read(str(wav_path), dtype="float32")
        if audio.ndim > 1:
            audio = np.mean(audio, axis=1)
        if len(audio) == 0:
            return [], self.backend_name

        if self._model is not None and self._get_speech_timestamps is not None:
            import torch

            tensor = torch.from_numpy(audio)
            raw_ts = self._get_speech_timestamps(
                tensor,
                self._model,
                sampling_rate=sr,
                threshold=threshold,
                min_speech_duration_ms=250,
                min_silence_duration_ms=200,
                speech_pad_ms=150,
            )
            segments = [
                {
                    "start": round(chunk_start_offset + seg["start"] / sr, 3),
                    "end": round(chunk_start_offset + seg["end"] / sr, 3),
                }
                for seg in raw_ts
                if seg["end"] > seg["start"]
            ]
            return segments, self.backend_name

        # Deterministic local energy-based VAD fallback when silero_vad is not installed
        frame_len = int(0.03 * sr)
        hop = int(0.015 * sr)
        if len(audio) < frame_len:
            return [], self.backend_name

        energies: List[float] = []
        times: List[float] = []
        for idx in range(0, len(audio) - frame_len + 1, hop):
            frame = audio[idx : idx + frame_len]
            rms = float(np.sqrt(np.mean(frame * frame) + 1e-12))
            energies.append(rms)
            times.append(idx / sr)

        if not energies:
            return [], self.backend_name

        arr = np.array(energies)
        noise_floor = float(np.percentile(arr, 20))
        speech_thresh = max(0.008, noise_floor * 2.5)
        active = arr >= speech_thresh

        segments: List[Dict[str, float]] = []
        in_seg = False
        seg_start = 0.0
        last_active_t = 0.0
        hangover = 0.25

        for t, is_sp in zip(times, active):
            if is_sp:
                if not in_seg:
                    in_seg = True
                    seg_start = max(0.0, t - 0.1)
                last_active_t = t + 0.03
            elif in_seg and (t - last_active_t) > hangover:
                if last_active_t - seg_start >= 0.25:
                    segments.append(
                        {
                            "start": round(chunk_start_offset + seg_start, 3),
                            "end": round(chunk_start_offset + last_active_t, 3),
                        }
                    )
                in_seg = False

        if in_seg and (last_active_t - seg_start) >= 0.25:
            segments.append(
                {
                    "start": round(chunk_start_offset + seg_start, 3),
                    "end": round(
                        chunk_start_offset + min(len(audio) / sr, last_active_t + 0.1), 3
                    ),
                }
            )

        return segments, self.backend_name
