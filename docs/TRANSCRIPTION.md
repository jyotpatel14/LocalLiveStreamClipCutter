# Multilingual Speech Transcription

## 1. Engine & Model Selection (`python_service/app/pipeline/transcriber.py`)

- **Runtime**: `faster-whisper` running locally on CUDA (`float16` on RTX 5070 12 GB) or CPU (`int8`).
- **Supported ASR Models**:
  - `large-v3-turbo` (default): fast multilingual inference with lower VRAM footprint (~3 GB).
  - `large-v3`: highest multilingual accuracy for heavy Gujarati/Hindi/English code-switching.
- **VRAM Isolation**: The Whisper model is explicitly unloaded (`unload()` + `torch.cuda.empty_cache()`) once Stage 6 completes, before `pyannote.audio` or Ollama loads into the 12 GB VRAM budget.

---

## 2. Language & Content Policies

- **Languages**: English (`en`), Hindi (`hi`), Gujarati (`gu`), and natural mid-sentence code-switching (`language=None` auto-detection).
- **Script & Slang Preservation**:
  - Uses `task="transcribe"` (never `"translate"`).
  - Preserves original Devanagari/Gujarati/Latin scripts, gaming terminology, Discord banter, incomplete sentences, and profanity without silent censoring.
- **Word-Level Timestamps & VAD**:
  - Enables `word_timestamps=True` and Silero VAD pre-filtering.

---

## 3. Transcript Record Schema

```json
{
  "id": "analysis_vid_c0_s0",
  "job_id": "analysis_vid",
  "chunk_index": 0,
  "start": 124.5,
  "end": 127.8,
  "text": "Bro, what the hell was that?",
  "language": "en",
  "speakerId": "speaker_1",
  "confidence": 0.94,
  "words": [
    { "word": "Bro,", "start": 124.5, "end": 124.8, "probability": 0.96 }
  ]
}
```
