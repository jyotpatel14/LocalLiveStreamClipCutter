import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { FFprobeService } from '../src/main/services/video/ffprobe.service';
import { GpuDetectionService } from '../src/main/services/hardware/gpu-detection.service';

const execAsync = promisify(exec);

describe('Video Processing Engine & Technical Integrity Integration', () => {
  const probeService = new FFprobeService();
  const gpuService = new GpuDetectionService();

  const tempDir = path.join(os.tmpdir(), 'yt-cutter-tests');
  const sourceVideoPath = path.join(tempDir, 'synthetic_source.mp4');
  const losslessClipPath = path.join(tempDir, 'clip_lossless.mp4');
  const accurateClipPath = path.join(tempDir, 'clip_accurate.mp4');

  beforeAll(async () => {
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    // Generate a 10-second synthetic test video with video (640x360, 30fps) and audio (sine wave 48kHz, stereo)
    const genCmd = [
      'ffmpeg',
      '-hide_banner -y',
      '-f lavfi -i testsrc=duration=10:size=640x360:rate=30',
      '-f lavfi -i "sine=frequency=440:duration=10:sample_rate=48000"',
      '-c:v libx264 -pix_fmt yuv420p',
      '-c:a aac -b:a 128k',
      `"${sourceVideoPath}"`,
    ].join(' ');

    await execAsync(genCmd);
  }, 30000);

  afterAll(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {}
  });

  it('verifies synthetic source video technical specifications using FFprobe', async () => {
    const probe = await probeService.probe(sourceVideoPath);

    expect(probe.videoStream).toBeDefined();
    expect(probe.videoStream?.width).toBe(640);
    expect(probe.videoStream?.height).toBe(360);
    expect(probe.videoStream?.fps).toBe(30);
    expect(probe.format.duration).toBeCloseTo(10, 0);

    expect(probe.audioStream).toBeDefined();
    expect(probe.audioStream?.sampleRate).toBe(48000);
    expect(probe.audioStream?.channels).toBe(1); // or 2
  });

  it('performs lossless stream-copy cut and preserves exact technical properties', async () => {
    // Cut 4 seconds: from 2.0s to 6.0s with stream copy (-c copy)
    const cutCmd = [
      'ffmpeg',
      '-hide_banner -y',
      '-ss 2.0',
      `-i "${sourceVideoPath}"`,
      '-t 4.0',
      '-c copy',
      `"${losslessClipPath}"`,
    ].join(' ');

    await execAsync(cutCmd);

    expect(fs.existsSync(losslessClipPath)).toBe(true);

    const probe = await probeService.probe(losslessClipPath);
    // Clip duration must be ~4 seconds (ONLY the selected clip, not the 10s source)
    expect(probe.format.duration).toBeGreaterThanOrEqual(3.5);
    expect(probe.format.duration).toBeLessThanOrEqual(4.5);

    // Resolution and FPS preserved
    expect(probe.videoStream?.width).toBe(640);
    expect(probe.videoStream?.height).toBe(360);
    expect(probe.videoStream?.fps).toBe(30);

    // Audio preserved
    expect(probe.audioStream?.sampleRate).toBe(48000);
  });

  it('performs frame-accurate export utilizing GPU hardware acceleration or CPU fallback', async () => {
    const hardware = await gpuService.detectHardware();
    const encoder = hardware.supportsH264Nvenc ? 'h264_nvenc' : 'libx264';

    // Frame-accurate cut from 1.5s to 4.5s (duration 3.0s)
    const accurateCmd = [
      'ffmpeg',
      '-hide_banner -y',
      '-ss 1.5',
      `-i "${sourceVideoPath}"`,
      '-t 3.0',
      `-c:v ${encoder}`,
      '-c:a aac -b:a 192k',
      `"${accurateClipPath}"`,
    ].join(' ');

    await execAsync(accurateCmd);

    expect(fs.existsSync(accurateClipPath)).toBe(true);

    const probe = await probeService.probe(accurateClipPath);
    expect(probe.format.duration).toBeCloseTo(3.0, 1);
    expect(probe.videoStream?.width).toBe(640);
    expect(probe.videoStream?.height).toBe(360);
    expect(probe.videoStream?.fps).toBe(30);
    expect(probe.audioStream).toBeDefined();
  });
});
