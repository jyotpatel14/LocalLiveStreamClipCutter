# YouTube Clips Cutter

> A professional, hardware-accelerated desktop video editor for clipping YouTube videos and livestreams at original quality using local FFmpeg and GPU acceleration.

![Version](https://img.shields.io/badge/Version-1.0.0-e11d48)
![Electron](https://img.shields.io/badge/Electron-34-blue)
![React](https://img.shields.io/badge/React-19-cyan)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)
![Hardware Acceleration](https://img.shields.io/badge/GPU-NVIDIA%20NVENC%20%7C%20Intel%20QSV%20%7C%20AMD%20AMF-green)
![Tests](https://img.shields.io/badge/Tests-21%2F21%20Passing-brightgreen)

**Version 1.0.0** • Developed by **Jyot Patel** in India

---

## Download Desktop Installer (Windows x64)

Download and run the Windows desktop installer (`v1.0.0`):

- **GitHub Releases (Direct Download)**: [YouTube-Clips-Cutter-Setup-1.0.0.exe](https://github.com/jyotpatel14/LocalLiveStreamClipCutter/releases/download/v1.0.0/YouTube-Clips-Cutter-Setup-1.0.0.exe) • [All Releases](https://github.com/jyotpatel14/LocalLiveStreamClipCutter/releases)
- **Local Built Installer**: `./release/YouTube-Clips-Cutter-Setup-1.0.0.exe` (generated via `npm run dist`)

### Installation Steps
1. Download `YouTube-Clips-Cutter-Setup-1.0.0.exe`.
2. Double-click the installer to choose your install location and automatically add a **Desktop** & **Start Menu** shortcut.
3. Ensure **FFmpeg** & **FFprobe** (`8.0+`) and **Node.js** (`18+`) are installed on your system `PATH` (`yt-dlp.exe` is bundled inside the installer):
   ```powershell
   winget install Gyan.FFmpeg
   ```

> [!NOTE]
> Because `YouTube-Clips-Cutter-Setup-1.0.0.exe` is ~121 MB (above GitHub's 100 MB repository file limit), `release/` is gitignored and the installer binary should be uploaded as a **GitHub Release** asset under tag `v1.0.0`.

---

## Key Features

1. **Clip Extraction Only**: Extracts and downloads **only** the selected clip timestamps—never downloads the entire livestream.
2. **Original Quality Preservation**: Preserves source resolution (up to 4K 60FPS), aspect ratio, frame rate, audio channels, and bitrates without arbitrary downscaling.
3. **Lossless Stream Copy**: Instant HTTP byte-range keyframe cuts using FFmpeg stream copy with zero generational transcoding degradation.
4. **Frame-Accurate Hardware Acceleration**: Millisecond precision powered by NVIDIA NVENC (RTX GPUs), Intel Quick Sync, and AMD AMF, with automated CPU fallback.
5. **Professional Studio Timeline**: Filmstrip preview thumbnails, draggable In/Out markers, playhead, frame stepping, keyboard shortcuts (`Space`, `I`, `O`), and millisecond inputs.
6. **Local & Private**: 100% offline cutting, zero cloud servers, zero mandatory user accounts. History and settings are stored locally in an embedded SQLite database.

---

## Tech Stack

- **Desktop Framework**: Electron 34, Node.js
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide React, Zustand
- **Media Engine**: Native FFmpeg 8.1+, FFprobe, yt-dlp
- **Hardware Acceleration**: NVIDIA NVENC, Intel QSV, AMD AMF, CPU (`libx264` / `libx265`)
- **Database**: SQLite (`sql.js` WebAssembly)

---

## Documentation

- [System Architecture](./docs/ARCHITECTURE.md)
- [Development & Build Guide](./docs/DEVELOPMENT.md)
- [Video Processing Pipeline](./docs/VIDEO_PROCESSING.md)
- [GPU Acceleration & Telemetry](./docs/GPU_ACCELERATION.md)
- [Testing & Quality Assurance](./docs/TESTING.md)
- [Troubleshooting & FAQ](./docs/TROUBLESHOOTING.md)
- [Project Roadmap](./docs/ROADMAP.md)

---

## Quick Start (Development & Build)

```powershell
# 1. Install dependencies
npm install

# 2. Run automated test suite
npm test

# 3. Build application (renderer + Electron main)
npm run build

# 4. Launch desktop application
npm start

# 5. Build Windows NSIS desktop installer (.exe) into ./release/
npm run dist
```

---

## Author & License

- **Developer**: Jyot Patel (India)
- **Version**: `1.0.0`
- **Usage Policy**: Intended solely for videos you own or are authorized to download and clip. Respect YouTube's Terms of Service, copyright restrictions, and access controls.
