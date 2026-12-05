# Audio Extraction, Chunking & Acoustic Analysis

## 1. Audio Extraction & Resumable Chunking (`python_service/app/pipeline/audio_extractor.py`)

- **YouTube Input**: Uses the bundled/configured `yt-dlp` binary (`--continue` for resumable download) to fetch `bestaudio[ext=m4a]/bestaudio/best`. Respects DRM, private video, expired URL, and access restrictions without bypassing them.
- **Local Multi-Track OBS Support**: When a local MKV/MP4 recording contains multiple audio streams, `detect_obs_audio_tracks` identifies:
  - Track 1: Full stream mix (`mix`)
  - Track 2: Microphone (`mic`)
  - Track 3: Game audio (`game`)
  - Track 4: Discord / voice comms (`discord`)
- **Dual Representation**:
  - Generates a speech-friendly 16 kHz mono 16-bit PCM WAV (`speech_16k_mono.wav`) preserving dynamic range without aggressive clipping normalization.
  - Retains access to the original audio file / multi-track streams for acoustic analysis.
- **Overlapping Chunks**:
  - Default chunk duration: `60s`, overlap: `5s` (configurable in Settings).
  - Existing chunk WAVs on disk are reused across retries/resumes so 4–8 hour livestreams never redo completed extraction.

---

## 2. Voice Activity Detection (`python_service/app/pipeline/vad.py`)

- Uses **Silero VAD** (ONNX or PyTorch backend when installed) per 60s chunk to find speech intervals `[start, end]`.
- Chunks with zero speech skip Whisper transcription, saving significant compute on long stream pauses.
- Deterministic local energy + noise-floor fallback operates when Silero VAD weights are not yet installed.

---

## 3. Acoustic Analysis (`python_service/app/pipeline/acoustics.py`)

Uses **Librosa** (with NumPy/SciPy fallback) to extract per-chunk acoustic metrics:
- **Intensity**: `rms_mean`, `rms_peak`, `db_peak`, `dynamic_range_db`, `sudden_spike_score`, and exact `spike_timestamps` (10+ dB jumps above `-36 dB`).
- **Vocal Behavior**: Pitch variation (`pitch_mean_hz`, `pitch_std_hz` via `librosa.yin`), `speaking_rate_wps` (words/sec), and intensity labels (`screaming_or_loud_reaction`, `excited_shouting_or_laughter`, `animated_conversation`, `quiet_or_silence`, `normal`).

---

## 4. Audio Event Classification (`python_service/app/pipeline/audio_events.py`)

- Uses local **YAMNet** (ONNX or local SavedModel under `~/.cache/yt-cutter-ai/yamnet`) to classify `laughter`, `screaming`, `shouting`, `gasp`, `sigh`, `explosion`, `gunfire`, `impact`, `music`, `celebration`, and `silence`.
- **Contextual Rule**: Audio events never independently declare a highlight (e.g., an explosion is not assumed to be a jumpscare); they feed structured evidence into the Qwen reasoning stage.
