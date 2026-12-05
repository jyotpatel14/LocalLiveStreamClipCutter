# Local Thumbnail Generation & Channel Style Profiling

## 1. Strict Local-Only Policy (`python_service/app/pipeline/thumbnail_service.py`)

Thumbnail generation runs exclusively through a local **ComfyUI** instance (`http://127.0.0.1:8188`). There is **no** cloud image-generation fallback. If ComfyUI is offline or has no checkpoint model installed in `ComfyUI/models/checkpoints`, the UI displays an actionable unavailable message.

---

## 2. Channel Style Profile Analysis

`analyze_channel_thumbnail_style` inspects public channel thumbnails (fetched via YouTube Data API or local reference images) to extract and persist a `ThumbnailStyleProfileRecord` in SQLite:
- Dominant 5-color hex palette
- Average brightness, contrast, and saturation
- Suggested text placement and composition style

---

## 3. Gameplay-Grounded Candidate Generation

For each exported clip:
1. FFmpeg extracts 3–5 representative frames (`1280×720` PNG) directly from the exported clip file.
2. Each frame is uploaded to local ComfyUI (`/upload/image`) and conditioned through an img2img workflow (`denoise=0.42`) guided by the channel style profile and clip context, preventing hallucinated gameplay scenes.
3. Outputs 3–5 candidates (default `4`) at `1280×720` (`16:9`) in PNG or JPEG, with individual selection and regeneration.
