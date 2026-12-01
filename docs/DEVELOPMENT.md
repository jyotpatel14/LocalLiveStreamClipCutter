# Development Guide: YouTube Clips Cutter

## 1. Prerequisites

Before running or building the project, ensure the following are installed:

- **Node.js**: Version 18+ (tested on Node 22/25)
- **npm**: Version 9+
- **FFmpeg & FFprobe**: Version 6.0+ (Full build with NVENC, QSV, AMF enabled recommended)
- **yt-dlp**: Placed in `bin/yt-dlp.exe` or available in system `PATH`.

---

## 2. Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Run in Development Mode
To launch the Vite development server and Electron together:
```bash
# Terminal 1: Run Vite development server
npm run dev

# Terminal 2: Run Electron
npm run build:electron
npm start
```

### 3. Run Automated Tests
Execute the complete unit and integration test suite:
```bash
npm test
```

### 4. Build for Production
Compiles both the React frontend and Electron TypeScript main process:
```bash
npm run build
```

---

## 3. Project Structure

```
youtubeCutter/
├── bin/
│   └── yt-dlp.exe               # Local yt-dlp binary
├── docs/                        # Comprehensive documentation
├── src/
│   ├── main/                    # Electron Main Process
│   │   ├── main.ts              # Window lifecycle & initialization
│   │   ├── ipc/                 # IPC event routers
│   │   └── services/            # Core backend services
│   │       ├── youtube/         # URL inspection & format retrieval
│   │       ├── video/           # FFmpeg, FFprobe, and thumbnail generation
│   │       ├── hardware/        # GPU detection & encoder probing
│   │       ├── storage/         # SQLite database & settings
│   │       └── export/          # Export job execution & progress
│   ├── preload/                 # Preload contextBridge script
│   ├── renderer/                # React 19 Frontend
│   │   ├── index.html
│   │   └── src/
│   │       ├── components/      # UI components & Sidebar
│   │       ├── features/        # Home, Editor, Timeline, History, Settings, About
│   │       ├── stores/          # Zustand state store
│   │       └── utils/           # Time, parsing, and formatting utilities
│   └── shared/                  # Common TypeScript interfaces & constants
├── tests/                       # Vitest automated test suite
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```
