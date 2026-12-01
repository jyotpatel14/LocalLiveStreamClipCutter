import { ipcMain, dialog, shell, BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants';
import { ExportRequest, AppSettings, ExportHistoryItem } from '../../shared/types';
import { YouTubeService } from '../services/youtube/youtube.service';
import { GpuDetectionService } from '../services/hardware/gpu-detection.service';
import { FFprobeService } from '../services/video/ffprobe.service';
import { ThumbnailService } from '../services/video/thumbnail.service';
import { DatabaseService } from '../services/storage/database.service';
import { SettingsService } from '../services/storage/settings.service';
import { ExportService } from '../services/export/export.service';

export function registerIpcHandlers(
  mainWindow: BrowserWindow,
  youtubeService: YouTubeService,
  gpuService: GpuDetectionService,
  ffprobeService: FFprobeService,
  thumbnailService: ThumbnailService,
  dbService: DatabaseService,
  settingsService: SettingsService,
  exportService: ExportService
) {
  // Push export progress events to renderer
  exportService.on('progress', (progress) => {
    console.log(`[Progress] [${progress.stage.toUpperCase()}] ${progress.percent}% | ${progress.stageMessage}`);
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.EXPORT_PROGRESS, progress);
    }
  });

  // YouTube inspection
  ipcMain.handle(IPC_CHANNELS.YOUTUBE_INSPECT, async (_, url: string) => {
    console.log(`[IPC] youtube:inspect called for URL: ${url}`);
    const metadata = await youtubeService.inspectVideo(url);
    console.log(`[IPC] youtube:inspect succeeded: "${metadata.title}" (${metadata.duration}s, ${metadata.resolutions.join(', ')})`);
    return metadata;
  });

  // Direct stream url
  ipcMain.handle(
    IPC_CHANNELS.YOUTUBE_GET_STREAM_URL,
    async (_, { url, formatId }: { url: string; formatId?: string }) => {
      console.log(`[IPC] youtube:get-stream-url called (formatId: ${formatId || 'auto'})`);
      return await youtubeService.getDirectStreamUrls(url, formatId);
    }
  );

  // Timeline thumbnail generation
  ipcMain.handle(
    IPC_CHANNELS.GENERATE_TIMELINE_THUMBNAILS,
    async (_, { sourceUrl, duration, count }: { sourceUrl: string; duration: number; count?: number }) => {
      console.log(`[IPC] generate-thumbnails called (duration: ${duration}s, count: ${count || 14})`);
      return await thumbnailService.generateThumbnails(sourceUrl, duration, count);
    }
  );

  // Video / Audio probing
  ipcMain.handle(IPC_CHANNELS.PROBE_FILE, async (_, filePath: string) => {
    console.log(`[IPC] probe:file called for ${filePath}`);
    return await ffprobeService.probe(filePath);
  });

  // Hardware detection
  ipcMain.handle(IPC_CHANNELS.HARDWARE_GET_INFO, async (_, forceRefresh?: boolean) => {
    console.log(`[IPC] hardware:get-info called (forceRefresh: ${Boolean(forceRefresh)})`);
    return await gpuService.detectHardware(forceRefresh);
  });

  // Export start
  ipcMain.handle(
    IPC_CHANNELS.EXPORT_START,
    async (_, { jobId, request }: { jobId: string; request: ExportRequest }) => {
      console.log(`\n============================================================`);
      console.log(`>>> [EXPORT INITIATED] Job ID: ${jobId}`);
      console.log(`    Title:     "${request.title}"`);
      console.log(`    URL:       ${request.videoUrl}`);
      console.log(`    Range:     ${request.startTime.toFixed(2)}s -> ${request.endTime.toFixed(2)}s (Duration: ${(request.endTime - request.startTime).toFixed(2)}s)`);
      console.log(`    Mode:      ${request.mode.toUpperCase()}`);
      console.log(`    Container: ${request.container.toUpperCase()}`);
      console.log(`    Format ID: ${request.selectedFormatId || 'auto'}`);
      console.log(`    Output:    ${request.outputDirectory}`);
      console.log(`============================================================\n`);

      const result = await exportService.startExport(jobId, request);

      console.log(`\n============================================================`);
      console.log(`<<< [EXPORT COMPLETED] Job ID: ${jobId}`);
      console.log(`    Output File: ${result.outputPath}`);
      console.log(`    File Size:   ${(result.fileSize / (1024 * 1024)).toFixed(2)} MB`);
      console.log(`    Duration:    ${result.duration.toFixed(2)}s`);
      console.log(`    Resolution:  ${result.resolution} @ ${result.fps} fps`);
      console.log(`    Encoder:     ${result.encoderUsed}`);
      console.log(`============================================================\n`);
      
      // Save to SQLite history
      try {
        const historyItem: ExportHistoryItem = {
          id: jobId,
          videoId: request.videoId,
          title: request.title,
          videoUrl: request.videoUrl,
          startTime: request.startTime,
          endTime: request.endTime,
          duration: result.duration,
          resolution: result.resolution,
          fps: result.fps,
          container: request.container,
          mode: request.mode,
          encoderUsed: result.encoderUsed,
          filePath: result.outputPath,
          fileSize: result.fileSize,
          createdAt: new Date().toISOString(),
          status: 'completed',
        };
        await dbService.addHistory(historyItem);
      } catch (err) {
        console.error('Failed to log export to history:', err);
      }

      return result;
    }
  );

  // Export cancel
  ipcMain.handle(IPC_CHANNELS.EXPORT_CANCEL, (_, jobId: string) => {
    console.log(`[IPC] export:cancel called for Job: ${jobId}`);
    return exportService.cancelExport(jobId);
  });

  // Open file in default media player
  ipcMain.handle(IPC_CHANNELS.EXPORT_OPEN_FILE, async (_, filePath: string) => {
    return await shell.openPath(filePath);
  });

  // Open containing folder
  ipcMain.handle(IPC_CHANNELS.EXPORT_OPEN_FOLDER, (_, filePath: string) => {
    shell.showItemInFolder(filePath);
    return true;
  });

  // Select output directory via native dialog
  ipcMain.handle(IPC_CHANNELS.EXPORT_SELECT_DIRECTORY, async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Export Directory',
    });
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0];
    }
    return null;
  });

  // Settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => {
    return settingsService.getSettings();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_, partial: Partial<AppSettings>) => {
    return settingsService.updateSettings(partial);
  });

  // History
  ipcMain.handle(IPC_CHANNELS.HISTORY_GET, async () => {
    return await dbService.getHistory();
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_ADD, async (_, item: ExportHistoryItem) => {
    return await dbService.addHistory(item);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_DELETE, async (_, id: string) => {
    return await dbService.deleteHistory(id);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_CLEAR, async () => {
    return await dbService.clearHistory();
  });
}
