import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ExportService } from '../src/main/services/export/export.service';
import { YouTubeService } from '../src/main/services/youtube/youtube.service';
import { GpuDetectionService } from '../src/main/services/hardware/gpu-detection.service';
import { FFprobeService } from '../src/main/services/video/ffprobe.service';
import { DatabaseService } from '../src/main/services/storage/database.service';
import { SettingsService } from '../src/main/services/storage/settings.service';
import { ThumbnailService } from '../src/main/services/video/thumbnail.service';
import { DEFAULT_SETTINGS, IPC_CHANNELS } from '../src/shared/constants';
import { ExportHistoryItem, ExportRequest } from '../src/shared/types';

const execFileAsync = promisify(execFile);

describe('Protected Clipping System Baseline Regression Suite', () => {
  const tempRoot = path.join(os.tmpdir(), `yt-cutter-regression-${Date.now()}`);
  const dbPath = path.join(tempRoot, 'regression.sqlite');
  const settingsPath = path.join(tempRoot, 'settings.json');
  const syntheticVideo = path.join(tempRoot, 'sample.mp4');

  beforeAll(async () => {
    fs.mkdirSync(tempRoot, { recursive: true });
    await execFileAsync('ffmpeg', [
      '-hide_banner',
      '-y',
      '-f', 'lavfi',
      '-i', 'testsrc=duration=6:size=320x180:rate=24',
      '-f', 'lavfi',
      '-i', 'sine=frequency=440:duration=6:sample_rate=44100',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      syntheticVideo,
    ]);
  }, 30000);

  afterAll(() => {
    try {
      if (fs.existsSync(tempRoot)) {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    } catch {}
  });

  it('preserves all existing IPC channel names and default settings keys', () => {
    expect(IPC_CHANNELS.YOUTUBE_INSPECT).toBe('youtube:inspect');
    expect(IPC_CHANNELS.YOUTUBE_GET_STREAM_URL).toBe('youtube:get-stream-url');
    expect(IPC_CHANNELS.EXPORT_START).toBe('export:start');
    expect(IPC_CHANNELS.EXPORT_CANCEL).toBe('export:cancel');
    expect(IPC_CHANNELS.EXPORT_PROGRESS).toBe('export:progress');
    expect(IPC_CHANNELS.SETTINGS_GET).toBe('settings:get');
    expect(IPC_CHANNELS.SETTINGS_UPDATE).toBe('settings:update');
    expect(IPC_CHANNELS.HISTORY_GET).toBe('history:get');

    expect(DEFAULT_SETTINGS.hardwareAcceleration).toBe(true);
    expect(DEFAULT_SETTINGS.preferLossless).toBe(true);
    expect(DEFAULT_SETTINGS.defaultFormat).toBe('mp4');
    expect(DEFAULT_SETTINGS.defaultQuality).toBe('original');
  });

  it('rejects invalid export boundaries in ExportService without side effects', async () => {
    const exportService = new ExportService(
      new YouTubeService(),
      new GpuDetectionService(),
      new FFprobeService()
    );

    const invalidReq: ExportRequest = {
      videoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      videoId: 'jNQXAC9IVRw',
      title: 'Test Clip',
      startTime: 25,
      endTime: 10,
      mode: 'lossless',
      container: 'mp4',
      outputDirectory: tempRoot,
      preserveAudioQuality: true,
    };

    await expect(exportService.startExport('invalid_job_1', invalidReq)).rejects.toThrow(
      /End time must be greater than start time/i
    );
    expect(exportService.cancelExport('non_existent_job')).toBe(false);
  });

  it('preserves DatabaseService export_history schema and CRUD operations', async () => {
    const db = new DatabaseService(dbPath);
    await db.init();

    const item: ExportHistoryItem = {
      id: 'hist_1',
      videoId: 'jNQXAC9IVRw',
      title: 'Regression History Item',
      videoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      startTime: 10,
      endTime: 25,
      duration: 15,
      resolution: '1920x1080',
      fps: 60,
      container: 'mp4',
      mode: 'lossless',
      encoderUsed: 'Stream Copy (Lossless)',
      filePath: path.join(tempRoot, 'clip.mp4'),
      fileSize: 1024000,
      createdAt: new Date().toISOString(),
      status: 'completed',
    };

    await db.addHistory(item);
    const list = await db.getHistory();
    expect(list.length).toBe(1);
    expect(list[0].id).toBe('hist_1');
    expect(list[0].title).toBe('Regression History Item');

    await db.deleteHistory('hist_1');
    expect((await db.getHistory()).length).toBe(0);

    await db.addHistory(item);
    await db.clearHistory();
    expect((await db.getHistory()).length).toBe(0);
  });

  it('preserves SettingsService load/update persistence and defaults', () => {
    const settingsSvc = new SettingsService(settingsPath);
    const initial = settingsSvc.getSettings();
    expect(initial.preferLossless).toBe(true);
    expect(initial.defaultFormat).toBe('mp4');

    const updated = settingsSvc.updateSettings({
      defaultFormat: 'mkv',
      preferLossless: false,
    });
    expect(updated.defaultFormat).toBe('mkv');
    expect(updated.preferLossless).toBe(false);

    // Reload from disk in fresh instance
    const reloadedSvc = new SettingsService(settingsPath);
    const reloaded = reloadedSvc.getSettings();
    expect(reloaded.defaultFormat).toBe('mkv');
    expect(reloaded.preferLossless).toBe(false);
    expect(reloaded.hardwareAcceleration).toBe(true);
  });

  it('generates timeline thumbnails from local video via ThumbnailService', async () => {
    const thumbSvc = new ThumbnailService();
    const thumbs = await thumbSvc.generateThumbnails(syntheticVideo, 6, 3);
    expect(thumbs.length).toBe(3);
    expect(thumbs[0].dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

    const empty = await thumbSvc.generateThumbnails('', 0, 3);
    expect(empty).toEqual([]);
  });
});
