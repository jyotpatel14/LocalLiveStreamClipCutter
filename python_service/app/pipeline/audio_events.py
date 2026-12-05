from __future__ import annotations

import csv
import importlib.util
import os
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import soundfile as sf

from ..models import AcousticChunkMetrics, AudioEventRecord


# Mapping of AudioSet / YAMNet class keywords to normalized event types
YAMNET_CATEGORY_MAP: Dict[str, str] = {
    "laughter": "laughter",
    "giggle": "laughter",
    "chuckle": "laughter",
    "scream": "screaming",
    "shriek": "screaming",
    "shout": "shouting",
    "yell": "shouting",
    "gasp": "gasp",
    "sigh": "sigh",
    "explosion": "explosion",
    "boom": "explosion",
    "gunshot": "gunfire",
    "machine gun": "gunfire",
    "bang": "impact",
    "thump": "impact",
    "crash": "impact",
    "slam": "impact",
    "music": "music",
    "cheering": "celebration",
    "applause": "celebration",
    "silence": "silence",
}


class AudioEventClassifier:
    """
    Local audio event classifier powered by YAMNet (local TFLite/ONNX/TF-Hub model)
    with deterministic acoustic-signature event detection when YAMNet weights are
    not yet installed. Never assumes an explosion means a jumpscare; emits neutral
    event observations for contextual LLM reasoning.
    """

    def __init__(self, models_cache_dir: Optional[Path] = None) -> None:
        self.models_cache_dir = models_cache_dir or (Path.home() / ".cache" / "yt-cutter-ai")
        self._interpreter = None
        self._tf_model = None
        self._class_names: List[str] = []
        self.backend_name = "uninitialized"

    def _load_class_map(self, csv_path: Path) -> List[str]:
        names: List[str] = []
        if csv_path.exists():
            with open(csv_path, "r", encoding="utf-8") as fh:
                reader = csv.DictReader(fh)
                for row in reader:
                    names.append(row.get("display_name", "unknown"))
        return names

    def load(self) -> None:
        if self.backend_name != "uninitialized":
            return

        # 1. Check local TFLite / ONNX YAMNet model in cache
        yamnet_onnx = self.models_cache_dir / "yamnet" / "yamnet.onnx"
        yamnet_csv = self.models_cache_dir / "yamnet" / "yamnet_class_map.csv"
        if yamnet_onnx.exists() and importlib.util.find_spec("onnxruntime") is not None:
            try:
                import onnxruntime as ort

                self._interpreter = ort.InferenceSession(
                    str(yamnet_onnx), providers=["CPUExecutionProvider"]
                )
                self._class_names = self._load_class_map(yamnet_csv)
                self.backend_name = "yamnet-onnx"
                return
            except Exception:
                pass

        # 2. Check TensorFlow / tensorflow_hub local cache
        if (
            importlib.util.find_spec("tensorflow") is not None
            and importlib.util.find_spec("tensorflow_hub") is not None
        ):
            try:
                local_tf_dir = self.models_cache_dir / "yamnet" / "saved_model"
                if local_tf_dir.exists():
                    import tensorflow_hub as hub

                    os.environ.setdefault("TFHUB_CACHE_DIR", str(self.models_cache_dir / "tfhub"))
                    self._tf_model = hub.load(str(local_tf_dir))
                    self._class_names = self._load_class_map(
                        local_tf_dir / "assets" / "yamnet_class_map.csv"
                    )
                    self.backend_name = "yamnet-tf-local"
                    return
            except Exception:
                pass

        self.backend_name = "acoustic-event-heuristic"

    @staticmethod
    def _normalize_label(raw_label: str) -> str:
        lower = raw_label.lower()
        for kw, norm in YAMNET_CATEGORY_MAP.items():
            if kw in lower:
                return norm
        return "sound_event"

    def classify_chunk(
        self,
        job_id: str,
        chunk_index: int,
        wav_path: Path,
        chunk_start_offset: float,
        chunk_end_offset: float,
        acoustics: Optional[AcousticChunkMetrics] = None,
        track_name: str = "mix",
    ) -> List[AudioEventRecord]:
        self.load()
        audio, sr = sf.read(str(wav_path), dtype="float32")
        if audio.ndim > 1:
            audio = np.mean(audio, axis=1)
        if len(audio) == 0:
            return []

        events: List[AudioEventRecord] = []

        # Run YAMNet if loaded
        if self._tf_model is not None:
            scores, _, _ = self._tf_model(audio)
            scores_np = scores.numpy()
            # YAMNet frame hop = 0.48s
            for frame_idx, frame_scores in enumerate(scores_np):
                top_idx = int(np.argmax(frame_scores))
                conf = float(frame_scores[top_idx])
                if conf < 0.30:
                    continue
                raw_label = (
                    self._class_names[top_idx]
                    if top_idx < len(self._class_names)
                    else f"class_{top_idx}"
                )
                norm = self._normalize_label(raw_label)
                if norm == "sound_event" and "speech" in raw_label.lower():
                    continue
                t0 = round(chunk_start_offset + frame_idx * 0.48, 2)
                t1 = round(min(chunk_end_offset, t0 + 0.96), 2)
                events.append(
                    AudioEventRecord(
                        id=f"{job_id}_ev_{chunk_index}_{frame_idx}",
                        job_id=job_id,
                        chunk_index=chunk_index,
                        start=t0,
                        end=t1,
                        event_type=norm,
                        raw_label=raw_label,
                        confidence=round(conf, 3),
                        track_name=track_name,
                    )
                )
            return self._merge_adjacent_events(events)

        # Fallback deterministic acoustic event extraction when YAMNet weights are not yet cached
        if acoustics is not None:
            for idx, spike_t in enumerate(acoustics.spike_timestamps):
                events.append(
                    AudioEventRecord(
                        id=f"{job_id}_ev_{chunk_index}_spk_{idx}",
                        job_id=job_id,
                        chunk_index=chunk_index,
                        start=max(chunk_start_offset, round(spike_t - 0.5, 2)),
                        end=min(chunk_end_offset, round(spike_t + 1.5, 2)),
                        event_type="sudden_loud_sound",
                        raw_label="Sudden acoustic intensity spike",
                        confidence=round(max(0.5, acoustics.sudden_spike_score), 3),
                        track_name=track_name,
                    )
                )

            if acoustics.vocal_intensity_label == "quiet_or_silence":
                events.append(
                    AudioEventRecord(
                        id=f"{job_id}_ev_{chunk_index}_sil",
                        job_id=job_id,
                        chunk_index=chunk_index,
                        start=chunk_start_offset,
                        end=chunk_end_offset,
                        event_type="silence",
                        raw_label="Silence / low ambient level",
                        confidence=0.85,
                        track_name=track_name,
                    )
                )
            elif acoustics.vocal_intensity_label == "screaming_or_loud_reaction":
                events.append(
                    AudioEventRecord(
                        id=f"{job_id}_ev_{chunk_index}_voc",
                        job_id=job_id,
                        chunk_index=chunk_index,
                        start=chunk_start_offset,
                        end=chunk_end_offset,
                        event_type="screaming",
                        raw_label="High-intensity vocal reaction",
                        confidence=0.72,
                        track_name=track_name,
                    )
                )
            elif acoustics.vocal_intensity_label == "excited_shouting_or_laughter":
                events.append(
                    AudioEventRecord(
                        id=f"{job_id}_ev_{chunk_index}_exc",
                        job_id=job_id,
                        chunk_index=chunk_index,
                        start=chunk_start_offset,
                        end=chunk_end_offset,
                        event_type="excited_reaction",
                        raw_label="Excited shouting or laughter burst",
                        confidence=0.68,
                        track_name=track_name,
                    )
                )

        return events

    @staticmethod
    def _merge_adjacent_events(events: List[AudioEventRecord]) -> List[AudioEventRecord]:
        if not events:
            return []
        merged: List[AudioEventRecord] = [events[0]]
        for ev in events[1:]:
            prev = merged[-1]
            if ev.event_type == prev.event_type and ev.start <= prev.end + 1.0:
                prev.end = max(prev.end, ev.end)
                prev.confidence = max(prev.confidence, ev.confidence)
            else:
                merged.append(ev)
        return merged
