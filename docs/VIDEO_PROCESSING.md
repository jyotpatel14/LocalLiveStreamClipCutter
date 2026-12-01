# Video Processing Engine

## 1. Core Principles

The processing engine is designed around two golden rules:
1. **Never download the complete stream or video** when the user only requested a short clip.
2. **Preserve original resolution, frame rate, aspect ratio, and audio quality** without unnecessary generational transcoding loss.

---

## 2. Processing Modes

### Mode A: Lossless / Stream Copy

When selecting **Lossless Mode**, the application uses native bitstream copying:

```bash
yt-dlp --download-sections "*START-END" --force-keyframes-at-cuts -f "bestvideo+bestaudio/best" --merge-output-format mp4 -o OUTPUT.mp4 URL
```

#### Characteristics:
- **Zero re-encoding**: Video and audio bitstreams are packaged directly into the destination container.
- **Maximum speed**: Processing speed is limited only by disk I/O and network throughput.
- **Keyframe alignment**: Cuts start at the nearest preceding keyframe (I-frame) to ensure visual stability without artifacting.

---

### Mode B: Frame-Accurate Export (GPU Accelerated)

When millisecond precision is required between arbitrary frames, the application employs frame-accurate two-stage seeking:

```bash
ffmpeg -hide_banner -y -ss PRE_SEEK -i VIDEO_STREAM -ss PRE_SEEK -i AUDIO_STREAM \
  -ss PRECISE_OFFSET -t DURATION \
  -map 0:v:0 -map 1:a:0 \
  -c:v h264_nvenc -preset p7 -cq 19 \
  -c:a aac -b:a 320k \
  -progress pipe:1 OUTPUT.mp4
```

#### Characteristics:
- **Input Pre-Seeking**: Seeks to a keyframe 5 seconds before the clip start to avoid long network decoding delays.
- **Output Offset Seeking**: Decodes only the remaining fractional seconds up to the exact cut frame.
- **Hardware Acceleration**: Dispatches frames to NVIDIA NVENC, Intel Quick Sync, or AMD AMF hardware engines.
- **Near-Lossless Quality**: Uses Constant Quality (`-cq 19` for NVENC / `-crf 18` for x264) with highest quality presets (`p7` / `medium`).
- **Audio Preservation**: Re-encodes audio at high fidelity (320 kbps AAC) or copies source streams.

---

## 3. Real-Time Progress Monitoring

Progress is captured asynchronously via FFmpeg's `-progress pipe:1` standard output:
- `out_time_us`: Microseconds of video rendered so far.
- Percent complete is computed dynamically: `(out_time_seconds / target_duration_seconds) * 100`.
- Provides accurate progress without estimating from raw stdout strings.
