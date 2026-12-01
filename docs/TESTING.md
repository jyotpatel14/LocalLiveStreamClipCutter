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
