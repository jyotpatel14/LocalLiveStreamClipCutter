# YouTube Clips Cutter

> A professional, hardware-accelerated desktop video editor for clipping YouTube videos and livestreams at original quality using local FFmpeg and GPU acceleration.

![Architecture](https://img.shields.io/badge/Electron-34-blue)
![React](https://img.shields.io/badge/React-19-cyan)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)
![Hardware Acceleration](https://img.shields.io/badge/GPU-NVIDIA%20NVENC%20%7C%20Intel%20QSV%20%7C%20AMD%20AMF-green)
![Tests](https://img.shields.io/badge/Tests-20%2F20%20Passing-brightgreen)

---

## Key Features

1. **Clip Extraction Only**: Extracts and downloads **only** the selected clip timestamps—never downloads the entire livestream.
2. **Original Quality Preservation**: Preserves source resolution (up to 4K 60FPS), aspect ratio, frame rate, audio channels, and bitrates without arbitrary downscaling.
3. **Lossless Stream Copy**: Instant keyframe cuts using FFmpeg stream copy with zero generational transcoding degradation.
4. **Frame-Accurate Hardware Acceleration**: Millisecond precision powered by NVIDIA NVENC (RTX GPUs), Intel Quick Sync, and AMD AMF, with automated CPU fallback.
5. **Professional Studio Timeline**: Filmstrip preview thumbnails, draggable In/Out markers, playhead, frame stepping, keyboard shortcuts (`Space`, `I`, `O`), and millisecond inputs.
6. **Local & Private**: 100% offline cutting, zero cloud servers, zero mandatory user accounts. History and settings are stored locally in an embedded SQLite database.

---

## Tech Stack

- **Desktop Framework**: Electron 34, Node.js
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Lucide React, Zustand
- **Media Engine**: Native FFmpeg 8.1+, FFprobe, yt-dlp
- **Hardware Acceleration**: NVIDIA NVENC, Intel QSV, AMD AMF, CPU (x264/x265)
- **Database**: SQLite (`sql.js` WebAssembly)

---

## Documentation

- [System Architecture](file:///docs/ARCHITECTURE.md)
- [Development & Build Guide](file:///docs/DEVELOPMENT.md)
- [Video Processing Pipeline](file:///docs/VIDEO_PROCESSING.md)
- [GPU Acceleration & Telemetry](file:///docs/GPU_ACCELERATION.md)
- [Testing & Quality Assurance](file:///docs/TESTING.md)
- [Troubleshooting & FAQ](file:///docs/TROUBLESHOOTING.md)
- [Project Roadmap](file:///docs/ROADMAP.md)

---

## Quick Start

```powershell
# 1. Install dependencies
npm install

# 2. Run automated test suite
npm test

# 3. Build application
npm run build

# 4. Launch desktop application
npm start
```
