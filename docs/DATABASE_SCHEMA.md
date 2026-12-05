# Database Schema (`youtube_cutter.sqlite` & `analysis_jobs.sqlite`)

## 1. Electron SQLite Database (`src/main/services/storage/database.service.ts`)

Uses `sql.js` (WebAssembly SQLite) stored at `<userData>/youtube_cutter.sqlite`.

### Preserved Existing Table
- `export_history`: Untouched 17-column baseline export log (`id`, `videoId`, `title`, `videoUrl`, `startTime`, `endTime`, `duration`, `resolution`, `fps`, `container`, `mode`, `encoderUsed`, `filePath`, `fileSize`, `createdAt`, `status`, `thumbnailUrl`).

### Additive Phase 15 Tables
| Table | Purpose | Primary / Key Columns |
|---|---|---|
| `livestreams` | Inspected source livestreams | `id` PK, `videoId`, `url`, `title`, `channel`, `durationSeconds` |
| `analysis_jobs` | Persistent analysis jobs & state | `jobId` PK, `videoId`, `status`, `currentStage`, `overallProgress`, `elapsedSeconds` |
| `audio_chunks` | Chunk boundary & file path references | `(jobId, chunkIndex)` PK, `startTime`, `endTime`, `filePath`, `status` |
| `transcript_segments` | Multilingual ASR segments | `id` PK, `jobId`, `startTime`, `endTime`, `text`, `language`, `speakerId` |
| `speakers` | Diarized speaker profiles & names | `(jobId, id)` PK, `speakerLabel`, `displayName`, `sampleAudioPath` |
| `audio_events` | Acoustic/YAMNet events | `id` PK, `jobId`, `startTime`, `endTime`, `eventType`, `confidence` |
| `highlight_candidates` | Discovered ranked highlight cards | `id` PK, `jobId`, `startTime`, `endTime`, `score`, `category`, explanations |
| `export_queue_items` | Persistent export & publish queue | `id` PK, `sortOrder`, `status`, `exportedFilePath`, `youtubeVideoId` |
| `exported_clips` | Exported queue clip artifacts | `id` PK, `queueItemId`, `filePath`, `fileSize`, `encoderUsed` |
| `youtube_channels` | Authenticated YouTube channels | `id` PK, `title`, `customUrl`, `subscriberCount` |
| `youtube_uploads` | Resumable upload progress & URIs | `id` PK, `queueItemId`, `status`, `bytesUploaded`, `resumableSessionUri` |
| `clip_metadata` | Local Qwen / edited clip metadata | `clipId` PK, `titleSuggestionsJson`, `selectedTitle`, `description`, `tagsJson` |
| `thumbnail_candidates` | Generated 1280×720 thumbnail paths | `id` PK, `clipId`, `filePath`, `sourceFramePath`, `selected` |
| `thumbnail_style_profiles` | Reusable channel visual styles | `id` PK, `channelId`, `dominantColorsJson`, `avgBrightness`, `avgContrast` |
| `application_settings` | Key/value extended settings store | `key` PK, `valueJson`, `updatedAt` |

Large audio/video binaries and images are stored on disk and referenced strictly by file path.

---

## 2. Python Service Checkpoint Database (`ai_workspace/analysis_jobs.sqlite`)

Stores per-chunk completion flags (`vad_done`, `asr_done`, `diarization_done`, `acoustics_done`, `events_done`), `stage_states`, `llm_windows`, and `transcript_embeddings` in SQLite WAL mode so interrupted or paused 7-hour jobs resume cleanly from the last completed chunk.
