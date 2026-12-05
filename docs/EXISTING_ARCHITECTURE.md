# Existing Architecture Audit (`YouTube Clips Cutter`)

This document records the baseline architecture of the existing **YouTube Clips Cutter** desktop application audited prior to implementing the local AI livestream highlight discovery and publishing enhancement.

---

## 1. Technology Stack Summary

| Layer | Technology | Entry / Key Files |
|---|---|---|
| **Desktop Runtime** | Electron 34.2.0 | `src/main/main.ts`, `src/preload/preload.ts` |
| **Frontend UI** | React 19, Vite 6, Tailwind CSS 3.4, Framer Motion, Lucide React | `src/renderer/src/App.tsx`, `src/renderer/src/features/*` |
| **State Management** | Zustand 5 | `src/renderer/src/stores/useAppStore.ts` |
| **Database** | `sql.js` (WebAssembly SQLite) | `src/main/services/storage/database.service.ts` |
| **Settings Storage** | JSON file (`settings.json` in `userData`) | `src/main/services/storage/settings.service.ts` |
| **Media Inspection** | `yt-dlp` + `ffprobe` | `src/main/services/youtube/youtube.service.ts`, `src/main/services/video/ffprobe.service.ts` |
| **Clipping Engine** | `yt-dlp --download-sections` + `ffmpeg` (NVENC / QSV / AMF / libx264) | `src/main/services/export/export.service.ts` |
| **Hardware Detection** | `nvidia-smi` + `ffmpeg -encoders` 1-frame probes | `src/main/services/hardware/gpu-detection.service.ts` |
| **Testing** | Vitest 3.x | `tests/*.test.ts`, `vitest.config.ts` |

---

## 2. Protected Existing Clipping Workflow

The existing clipping system is a **protected, production-ready module** and must remain 100% intact:

1. **URL Input (`HomeView.tsx` → `useAppStore.loadVideo`)**:
   - Invokes `window.electronAPI.inspectVideo(url)` (`IPC_CHANNELS.YOUTUBE_INSPECT`).
   - `YouTubeService.inspectVideo` validates against `YOUTUBE_URL_REGEX` (or 11-char ID), spawns `yt-dlp --dump-single-json --js-runtimes node --no-warnings --no-playlist --skip-download`, parses `VideoMetadata` (formats, resolutions, FPS, codecs, live/DVR flags, preview URL).
   - If `previewUrl` is empty, calls `getDirectStreamUrls(url)`.
   - Switches to `editor` tab and generates 14 timeline thumbnails asynchronously via `ThumbnailService.generateThumbnails`.
2. **Clip Boundary Selection (`EditorView.tsx`, `VideoPlayer.tsx`, `Timeline.tsx`, `RightPanel.tsx`)**:
   - HTML5 `<video>` player with frame stepping, playback speed (`0.25x`–`2x`), `Loop Selection`, and `Clip Only` modes.
   - Interactive zoomed timeline (`1x`–`10x`) with draggable Start/End handles, `[I]` / `[O]` hotkeys, and `HH:MM:SS.mmm` text inputs.
   - `RightPanel` lets the user choose `lossless` vs `frame_accurate`, container (`mp4`, `mkv`, `webm`), and source resolution.
3. **Export Execution (`ExportModal.tsx` → `useAppStore.startExport` → `IPC_CHANNELS.EXPORT_START` → `ExportService.startExport`)**:
   - Validates `endTime > startTime`.
   - Sanitizes title and formats output filename (`${sanitizedTitle}_${Math.round(startTime)}s-${Math.round(endTime)}s.${container}`, or `customFilename` with `_clip` collision guard).
   - **Mode A (`lossless`)**: Spawns `yt-dlp --download-sections *start-end --downloader ffmpeg` with `--merge-output-format` and parses stdout/stderr progress.
   - **Mode B (`frame_accurate`)**: Resolves direct video & audio URLs via `YouTubeService.getDirectStreamUrls`, computes `preSeek = max(0, startTime - 5)` and `preciseOffset`, spawns `ffmpeg` with selected encoder (`h264_nvenc` / `hevc_nvenc` / `h264_qsv` / `h264_amf` / `libx264` CPU fallback), parses `-progress pipe:1`.
   - **Finalization (`finalizeExport`)**: Probes output with `FFprobeService.probe`, automatically recovers missing audio stream by downloading audio section with `yt-dlp` and muxing locally, emits `completed` `ExportProgress`, and logs `ExportHistoryItem` to SQLite `export_history`.

---

## 3. Protected Interfaces, Channels, & Data Structures

- **IPC Channels (`src/shared/constants/index.ts`)**: `youtube:inspect`, `youtube:get-stream-url`, `video:generate-timeline-thumbnails`, `video:probe-file`, `hardware:get-info`, `hardware:benchmark`, `export:start`, `export:cancel`, `export:progress`, `export:open-file`, `export:open-folder`, `export:select-directory`, `settings:get`, `settings:update`, `history:get`, `history:add`, `history:delete`, `history:clear`, `app:get-paths`.
- **SQLite Table (`youtube_cutter.sqlite`)**: `export_history` with 17 columns (`id` PK through `thumbnailUrl`).
- **Settings File (`settings.json`)**: `AppSettings` flat JSON object loaded via `{ ...defaults, ...parsed }`.
- **UI Tabs (`Sidebar.tsx` / `App.tsx`)**: `'home' | 'editor' | 'history' | 'settings' | 'about'`.

---

## 4. Baseline Verification Status

- `npm test`: 4 test files, 21 tests passing (`timestamp.test.ts`, `url-handling.test.ts`, `gpu-detection.test.ts`, `video-processing-integration.test.ts`).
- `npm run build`: Vite renderer bundle (`dist-renderer/`) and Electron TypeScript build (`dist-electron/`) succeed cleanly.
- Native binaries verified on workstation: `bin/yt-dlp.exe`, `ffmpeg 8.1`, `ffprobe`, `NVIDIA GeForce RTX 5070` (12,227 MiB VRAM), Ollama (`qwen3.5:35b-a3b`, `qwen3:14b`, `nomic-embed-text:latest`), Python 3.10.11 & Python 3.12.10.
