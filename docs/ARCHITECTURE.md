# System Architecture: YouTube Clips Cutter

## 1. Overview

**YouTube Clips Cutter** is an offline-first, hardware-accelerated desktop application designed to extract high-precision clips from YouTube videos and livestreams without downloading entire source streams or sacrificing technical quality.

The application follows a decoupled multi-process architecture consisting of:
- **Electron Main Process**: Orchestrates native processes (FFmpeg, FFprobe, yt-dlp), system hardware queries, SQLite storage, and file system operations.
- **Secure Preload Bridge**: Exposes a typed, strictly sanitized IPC interface using `contextBridge` with `contextIsolation: true` and `nodeIntegration: false`.
- **React 19 Renderer Process**: High-performance UI built with Vite, Tailwind CSS, Lucide icons, Framer Motion, and Zustand for responsive state management.
- **Embedded WebAssembly SQLite Engine**: Zero-compilation local persistence for settings and export history.

```mermaid
flowchart TD
    subgraph Renderer ["Renderer Process (React + Vite)"]
        UI["Modern Dark Studio UI"]
        Player["Video Player & Controls"]
        Timeline["Timeline & Markers"]
        Store["Zustand App Store"]
    end

    subgraph Preload ["Preload Isolation Layer"]
        Bridge["contextBridge (electronAPI)"]
    end

    subgraph Main ["Electron Main Process (Node.js)"]
        IPC["IPC Router"]
        YT["YouTube Ingestion Service"]
        GPU["GPU & Hardware Detection"]
        Export["Export & Progress Pipeline"]
        Probe["FFprobe Inspection Service"]
        Thumb["Thumbnail Extraction Engine"]
        DB["SQLite Database Service"]
        Settings["Settings Service"]
    end

    subgraph NativeTools ["Local System Binaries"]
        FFmpegBin["FFmpeg (NVENC / QSV / AMF)"]
        FFprobeBin["FFprobe"]
        YtDlpBin["yt-dlp Native Binary"]
    end

    UI --> Store
    Player --> Store
    Timeline --> Store
    Store <--> Bridge
    Bridge <--> IPC
    IPC --> YT
    IPC --> GPU
    IPC --> Export
    IPC --> Probe
    IPC --> Thumb
    IPC --> DB
    IPC --> Settings

    YT --> YtDlpBin
    Probe --> FFprobeBin
    Export --> FFmpegBin
    Thumb --> FFmpegBin
    GPU --> FFmpegBin
```

---

## 2. Security Model

1. **Context Isolation**: The renderer never has direct access to Node.js internals or arbitrary shell execution.
2. **Strict IPC Validation**: Every parameter passed through IPC (e.g., URLs, start/end timestamps, file paths) is validated against strict regex patterns and boundary checks.
3. **No Arbitrary Shell Injection**: All external commands are spawned using parameterized argument arrays (`execFile` / `spawn`), preventing shell command injection.
4. **Legitimate Access & DRM Compliance**: The application strictly refuses access to private, restricted, or DRM-protected streams and does not bypass access control mechanisms.

---

## 3. Storage Architecture

Export history and user settings are persisted using `sql.js` (SQLite in WebAssembly) writing directly to `youtube_cutter.sqlite` in the user application data directory.
- Relational schema ensures fast indexing, sorting by timestamp, and instant query execution.
- No native C++ node-gyp build dependencies, preventing platform-specific compilation errors across Node and Electron runtime upgrades.
