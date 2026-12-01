# Project Roadmap: YouTube Clips Cutter

## Milestone 1: Core Foundation (Current v1.0.0)
- [x] Full Electron + React 19 + TypeScript + Vite + Tailwind desktop application.
- [x] YouTube video & livestream replay URL import and metadata inspection.
- [x] Interactive timeline with frame stepping, draggable start/end handles, and millisecond precision.
- [x] Lossless Stream Copy export mode (`-c copy`).
- [x] Frame-Accurate Export with NVIDIA NVENC, Intel QSV, AMD AMF, and CPU fallback.
- [x] Zero entire-livestream downloading: extracts only the requested section.
- [x] SQLite persistence for export history and settings.
- [x] Complete automated test suite with synthetic video verification.

---

## Milestone 2: Multi-Clip & Batch Queueing
- [ ] Multi-marker clip queueing (define multiple clips on a single timeline and export concurrently).
- [ ] Automatic YouTube chapter marker detection and one-click chapter clip extraction.
- [ ] Export queue manager with priority ordering.

---

## Milestone 3: Audio & Caption Enhancements
- [ ] EBU R128 audio normalization for consistent clip volume.
- [ ] Subtitle extraction and optional hard-burned caption rendering.
- [ ] High-frame-rate animated GIF and WebP clip export presets.
