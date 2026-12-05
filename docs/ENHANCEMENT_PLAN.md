# Enhancement Plan: Fully Local AI Livestream Highlight Discovery & Publishing

## 1. Guiding Constraint

**Absolute priority:** Preserve the existing clipping engine (`ExportService`, `YouTubeService`, `FFprobeService`, `ThumbnailService`, `GpuDetectionService`, `EditorView`, `ExportModal`, `HistoryView`, and existing IPC contracts) completely unchanged in behavior, paths, naming conventions, and UI workflows.

If every new AI module is disabled, uninstalled, or fails, the original YouTube Clipper must continue to work identically.

---

## 2. Phased Architecture Rollout

| Phase | Scope | Key Deliverables |
|---|---|---|
| **Phase 0** | Codebase audit & baseline tests | `EXISTING_ARCHITECTURE.md`, `ENHANCEMENT_PLAN.md`, `TECHNICAL_DECISIONS.md`, `LOCAL_AI_ARCHITECTURE.md`, `tests/baseline-regression.test.ts` |
| **Phase 1–5** | Local Python audio analysis service | `python_service/` FastAPI + SSE server, FFmpeg resumable audio extraction & chunking, Silero VAD, `faster-whisper` multilingual ASR (en/hi/gu), `pyannote.audio` speaker diarization, Librosa acoustics, YAMNet audio events |
| **Phase 6–7** | Local Ollama reasoning & discovery | `ollama_client.py` (`qwen3.5:35b-a3b`, `qwen3:14b`, `nomic-embed-text:latest`), hierarchical window analysis, optional user context prompt guidance, candidate scoring & explanations |
| **Phase 8** | Discovery UI & YouTube preview | `DiscoveryView` with livestream header, 15-stage live progress dashboard, speaker manager, filterable candidate cards, official YouTube IFrame Player API preview & boundary adjustment |
| **Phase 9–11** | Export queue, local metadata & thumbnails | Persistent `ExportQueueService` calling existing `ExportService.startExport`, Qwen metadata generator, ComfyUI local thumbnail generator + channel style profiler |
| **Phase 12** | YouTube Data API v3 & OAuth 2.0 | `YouTubePublishService` with desktop OAuth loopback, channel/playlist selection, resumable upload, custom thumbnail upload, full metadata options |
| **Phase 13–15** | Real-time 15-stage progress, settings & DB | Backward-compatible SQLite schema extension (15 new tables), extended `AppSettings` with explicit Local-Only mode, comprehensive `SettingsView` |
| **Phase 16–18** | Testing, benchmarking & documentation | Vitest + Pytest test suites, synthetic 15m/1h/4h/8h performance harness, complete `docs/` suite |

---

## 3. Non-Interference & Resource Isolation Design

1. **Separate Processing Queues**:
   - Manual clipping (`ExportService`) runs immediately on demand.
   - AI analysis runs in a separate managed Python subprocess (`PythonServiceManager`) on `127.0.0.1` with configurable CPU thread limits and sequential GPU model scheduling (never holding Whisper + Pyannote + Qwen in 12 GB VRAM at the same time).
   - Background `ExportQueueService` processes items sequentially via `ExportService.startExport` and yields when a manual export is active.
2. **Additive Persistence**:
   - `export_history` table in `youtube_cutter.sqlite` is untouched.
   - New tables are created idempotently with `CREATE TABLE IF NOT EXISTS`.
   - `settings.json` preserves all flat keys in `AppSettings` and merges new nested config sections with safe defaults.
