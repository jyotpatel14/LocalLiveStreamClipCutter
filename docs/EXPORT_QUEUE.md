# Persistent Export Queue & Protected Clipping Integration

## 1. Non-Duplication Guarantee (`src/main/services/export/export-queue.service.ts`)

`ExportQueueService` **never** duplicates FFmpeg or `yt-dlp` clipping logic. Every queued clip export delegates directly to the protected `ExportService.startExport(jobId, request)` method, ensuring:
- Identical Lossless Stream Copy and Frame-Accurate GPU (NVENC/QSV/AMF) behavior.
- Identical audio recovery muxing and FFprobe verification.
- Identical file naming conventions, export directories, and `export_history` logging.

---

## 2. Queue Persistence & Lifecycle

Queue items are stored in the `export_queue_items` SQLite table with explicit status transitions:

```text
Queued -> Processing -> Ready -> Uploaded
                     \-> Failed (retryable)
                     \-> Cancelled
```

Supported operations:
- **Add Candidate** (explicitly selected by the user; no automatic export of unselected candidates).
- **Adjust Start/End Timestamps** before exporting.
- **Reorder** (`sortOrder` persisted in SQLite).
- **Export Individually** or **Export All Queued** (sequential execution).
- **Pause / Resume** queue processing.
- **Retry** failed exports cleanly.
- **Remove** items from the queue.
