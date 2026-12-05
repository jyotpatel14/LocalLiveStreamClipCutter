# Testing Guide & Quality Assurance

## 1. Automated Test Suite

The test suite runs with **Vitest** and covers both isolated unit functions and full end-to-end video processing pipelines using locally synthesized media:

```bash
npm test
```

---

## 2. Test Suites Summary

### 1. `tests/url-handling.test.ts`
- Tests extraction of 11-character video IDs across standard watch links, timestamped links, Shorts, youtu.be shortlinks, and live stream URLs.
- Tests rejection of malicious, malformed, or non-YouTube URLs.
- Validates URL sanitization.

### 2. `tests/timestamp.test.ts`
- Verifies millisecond-accurate conversion between raw seconds and `HH:MM:SS.mmm` strings.
- Tests boundary conditions: negative durations, inverted start/end times, zero durations.
- Verifies human-readable file size formatting (`B`, `KB`, `MB`, `GB`).

### 3. `tests/gpu-detection.test.ts`
- Validates hardware encoder detection.
- Confirms GPU encoders receive higher priority than CPU fallbacks.
- Verifies CPU fallbacks (`libx264` / `libx265`) are always present.

### 4. `tests/video-processing-integration.test.ts`
- **Synthetic Video Generator**: Generates a self-contained 10-second test video with video (`640x360 @ 30fps`) and audio (`48000 Hz stereo sine tone`).
- **Lossless Stream-Copy Test**: Cuts a 4.0-second clip and probes with FFprobe to verify duration, resolution, frame rate, and audio stream integrity.
- **Frame-Accurate Hardware Acceleration Test**: Performs a 3.0-second cut using NVIDIA NVENC (or CPU fallback) and verifies strict technical metrics via FFprobe.

### 5. `tests/baseline-regression.test.ts`
- Verifies all protected IPC channels, `DEFAULT_SETTINGS`, `ExportService` boundary checks, `DatabaseService` `export_history` CRUD, `SettingsService` persistence, and `ThumbnailService` frame extraction remain intact.

### 6. `tests/export-queue-and-persistence.test.ts`
- Verifies legacy `settings.json` migration, SQLite persistence for analysis jobs, candidates, and thumbnail style profiles, `ExportQueueService` delegation to `ExportService`, reorder/retry/timestamp adjustment, and `YouTubePublishService` disconnected/unexported safeguards (no public uploads run in tests).

---

## 3. Python Audio Intelligence Test Suite

Run with:

```powershell
python -m unittest discover -s python_service/tests -v
```

Covers (`python_service/tests/test_audio_and_discovery.py`):
- Synthetic multi-segment FFmpeg audio extraction, overlapping chunking (`10s` + `2s` overlap), and checkpoint resumption.
- Multilingual transcript record validation (`en`, `hi`, `gu`, profanity & original script preservation, word timestamps).
- VAD segmentation, acoustic spike detection (`>10 dB` jump), and audio event classification.
- Speaker turn assignment and sample `.wav` extraction.
- Hierarchical windowing, multi-factor highlight scoring, local-only Ollama guard (blocks remote URLs), channel thumbnail style profiling, ComfyUI unavailable guard (no cloud fallback), 15-stage `JobStore` checkpointing, and synthetic `15m / 1h / 4h / 8h` scaling benchmarks.
