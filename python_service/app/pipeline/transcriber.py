from __future__ import annotations

import gc
import importlib.util
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..models import TranscriptSegment, WordTimestamp


class WhisperTranscriber:
    """
    Local multilingual speech recognition powered by faster-whisper.
    Supports English, Hindi, Gujarati, and code-switching while preserving
    original scripts, slang, gaming terms, and profanity without silent translation.
    """

    def __init__(
        self,
        model_name: str = "large-v3-turbo",
        device: str = "auto",
        compute_type: str = "auto",
        download_root: Optional[Path] = None,
        local_files_only: bool = True,
    ) -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self.download_root = str(download_root) if download_root else None
        self.local_files_only = local_files_only
        self._model = None
        self.resolved_device = "cpu"
        self.resolved_compute_type = "int8"

    @staticmethod
    def is_available() -> bool:
        return importlib.util.find_spec("faster_whisper") is not None

    def _resolve_device(self) -> tuple[str, str]:
        if self.device in {"cuda", "cpu"}:
            dev = self.device
        else:
            dev = "cpu"
            try:
                import torch

                if torch.cuda.is_available():
                    dev = "cuda"
            except Exception:
                # Check ctranslate2 CUDA count directly if torch is not installed
                try:
                    import ctranslate2

                    if ctranslate2.get_cuda_device_count() > 0:
                        dev = "cuda"
                except Exception:
                    dev = "cpu"

        if self.compute_type != "auto":
            ctype = self.compute_type
        elif dev == "cuda":
            ctype = "float16"
        else:
            ctype = "int8"
        return dev, ctype

    def load(self) -> None:
        if self._model is not None:
            return
        if not self.is_available():
            raise RuntimeError(
                "faster-whisper is not installed. Run python_service/scripts/setup_models.py to install local ASR dependencies."
            )
        from faster_whisper import WhisperModel

        dev, ctype = self._resolve_device()
        self.resolved_device = dev
        self.resolved_compute_type = ctype
        try:
            self._model = WhisperModel(
                self.model_name,
                device=dev,
                compute_type=ctype,
                download_root=self.download_root,
                local_files_only=self.local_files_only,
            )
        except Exception as exc:
            if self.local_files_only:
                raise RuntimeError(
                    f"Whisper model '{self.model_name}' is not cached locally for offline use. "
                    f"Run once: python_service\\.venv\\Scripts\\python.exe "
                    f"python_service\\scripts\\setup_models.py --download-whisper {self.model_name} "
                    f"({exc})"
                ) from exc
            raise

    def unload(self) -> None:
        if self._model is not None:
            del self._model
            self._model = None
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

    def transcribe_chunk(
        self,
        job_id: str,
        chunk_index: int,
        wav_path: Path,
        chunk_start_offset: float,
        vad_segments: Optional[List[Dict[str, float]]] = None,
        language_hint: Optional[str] = None,
    ) -> List[TranscriptSegment]:
        # Skip transcription if VAD ran and confirmed zero speech in chunk
        if vad_segments is not None and len(vad_segments) == 0:
            return []

        self.load()
        assert self._model is not None

        # IMPORTANT: Do NOT pass an English-only initial_prompt when auto-detecting
        # multilingual speech (English / Hindi / Gujarati), or Whisper will bias toward
        # English translation/transliteration instead of native scripts & phrasing.
        lang_arg = language_hint if language_hint and language_hint not in {"auto", "multi"} else None

        segments_iter, info = self._model.transcribe(
            str(wav_path),
            task="transcribe",  # Never translate silently to English
            language=lang_arg,  # Auto-detect English / Hindi / Gujarati / code-switching
            beam_size=5,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 450},
            condition_on_previous_text=False,
        )

        detected_lang = getattr(info, "language", "unknown") or "unknown"
        results: List[TranscriptSegment] = []

        for idx, seg in enumerate(segments_iter):
            text = (seg.text or "").strip()
            if not text:
                continue

            abs_start = round(chunk_start_offset + float(seg.start), 3)
            abs_end = round(chunk_start_offset + float(seg.end), 3)
            if abs_end <= abs_start:
                continue

            # Convert avg_logprob to bounded 0..1 confidence
            avg_logprob = getattr(seg, "avg_logprob", -0.5)
            no_speech_prob = getattr(seg, "no_speech_prob", 0.0)
            conf = max(0.0, min(1.0, (1.0 + max(-2.0, min(0.0, avg_logprob)) / 2.0) * (1.0 - no_speech_prob * 0.5)))

            words: List[WordTimestamp] = []
            for w in getattr(seg, "words", None) or []:
                words.append(
                    WordTimestamp(
                        word=(w.word or "").strip(),
                        start=round(chunk_start_offset + float(w.start), 3),
                        end=round(chunk_start_offset + float(w.end), 3),
                        probability=round(float(getattr(w, "probability", 1.0)), 3),
                    )
                )

            results.append(
                TranscriptSegment(
                    id=f"{job_id}_c{chunk_index}_s{idx}",
                    job_id=job_id,
                    chunk_index=chunk_index,
                    start=abs_start,
                    end=abs_end,
                    text=text,
                    language=detected_lang,
                    speakerId="speaker_1",
                    confidence=round(conf, 3),
                    words=words,
                )
            )

        return results
