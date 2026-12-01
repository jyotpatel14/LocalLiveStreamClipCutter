# GPU Hardware Acceleration & Encoder Detection

## 1. Detection Architecture

The application never hardcodes GPU availability. Instead, it employs a two-tier hardware verification routine at startup:

1. **Hardware Telemetry Check**:
   - Queries `nvidia-smi` for NVIDIA GPU name (e.g. *NVIDIA GeForce RTX 5070*), total VRAM, driver version, and active utilization.
2. **Functional 1-Frame Encoder Probe**:
   - Rather than assuming an encoder works because it is compiled into FFmpeg, the service executes a real 1-frame test encode in memory:
   ```bash
   ffmpeg -v error -f lavfi -i testsrc=duration=1:size=640x360:rate=30 -c:v ENCODER_NAME -frames:v 1 -f null -
   ```
   - Only encoders that return exit code 0 without hardware driver faults are marked available.

---

## 2. Priority Hierarchy

Encoders are prioritized in the following order:

| Rank | Encoder ID | Hardware Platform | Mode & Codec |
| :--- | :--- | :--- | :--- |
| **1** | `h264_nvenc` | NVIDIA RTX / GTX | NVENC H.264 (Preset P7, CQ 19) |
| **2** | `hevc_nvenc` | NVIDIA RTX / GTX | NVENC HEVC (Preset P7, CQ 21) |
| **3** | `av1_nvenc` | NVIDIA RTX 40/50 Series | NVENC AV1 (Preset P7, CQ 23) |
| **4** | `h264_qsv` | Intel Core / Arc / Iris | Intel Quick Sync H.264 |
| **5** | `h264_amf` | AMD Radeon / Ryzen APU | AMD AMF H.264 |
| **6** | `h264_videotoolbox` | Apple Silicon | Apple VideoToolbox |
| **7** | `libx264` | Any CPU | Multi-threaded CPU Software Fallback |
| **8** | `libx265` | Any CPU | Multi-threaded CPU HEVC Fallback |

---

## 3. Resilient Fallback Engine

If a hardware encoder fails during export (for example, if another heavy 3D application or game exhausts VRAM, or a driver crash occurs):
1. The process captures the error event cleanly without crashing the Electron app.
2. The export pipeline logs a warning and automatically falls back to `libx264` CPU software encoding.
3. The UI notifies the user that CPU fallback is active, ensuring the export completes successfully.
