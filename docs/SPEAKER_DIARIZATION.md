# Speaker Diarization & Identification

## 1. Local Diarization (`python_service/app/pipeline/diarizer.py`)

- **Engine**: `pyannote.audio` (`pyannote/speaker-diarization-3.1`) executed locally on CUDA or CPU.
- **One-Time Setup**: Hugging Face gated model weights require a one-time explicit download using `HF_TOKEN` after accepting the model terms. Once cached locally, `Pipeline.from_pretrained(..., local_files_only=True)` runs completely offline.
- **Fair Attribution**: Never assumes the loudest speaker is the streamer. Speaker labels (`speaker_1`, `speaker_2`, ...) are assigned by maximum temporal overlap against transcript segments.

---

## 2. Speaker Replay & Persistent Renaming

- During Stage 7, `assign_speakers_to_segments` extracts a clean 1–8 second WAV clip (`speaker_samples/speaker_N.wav`) for each detected speaker.
- In the **AI Highlights** UI, the user can:
  1. Replay each speaker's voice sample directly inside the dashboard.
  2. Rename speakers persistently (`Speaker 1 → Me`, `Speaker 2 → Discord Friend 1`, etc.).
  3. Filter discovered highlight candidates by speaker name.
- Renamed speaker profiles are persisted in both the Python `analysis_jobs.sqlite` checkpoint database and the Electron `youtube_cutter.sqlite` database.
