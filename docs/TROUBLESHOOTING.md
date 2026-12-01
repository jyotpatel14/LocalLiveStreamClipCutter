# Troubleshooting Guide

## 1. Common Issues and Resolutions

### Issue: "FFmpeg is not recognized as an internal or external command"
- **Cause**: FFmpeg is not installed or not registered in your Windows system `PATH`.
- **Solution**:
  1. Download the full FFmpeg build from [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) or install via winget:
     ```powershell
     winget install Gyan.FFmpeg
     ```
  2. Verify that running `ffmpeg -version` in PowerShell succeeds.

---

### Issue: "Unable to inspect video / Video unavailable"
- **Cause**: The video may be private, members-only, restricted by geography, or blocked by copyright/DRM.
- **Solution**: Verify the video plays in an incognito browser window without requiring an account login. The application respects access controls and DRM.

---

### Issue: "Livestream still running without DVR"
- **Cause**: Some active YouTube livestreams have DVR rewinding disabled by the channel owner.
- **Solution**: For livestreams without DVR, clipping can only occur after the stream concludes and YouTube finishes processing the stream archive replay.

---

### Issue: "GPU Encoder initialization failed"
- **Cause**: Another intensive 3D process (such as a modern game or 3D rendering suite) has allocated all available GPU hardware encode sessions or VRAM.
- **Solution**:
  - The application automatically switches to CPU software encoding (`libx264`) as a fallback.
  - You can also navigate to **Settings** and set the preferred encoder to **CPU Software (x264)**.

---

### Issue: Export Cancelled or Disk Full
- **Cause**: Insufficient disk space on the selected export drive.
- **Solution**: Select a different output directory with ample free storage in the export confirmation dialog or **Settings** page.
