import { ipcMain, dialog, shell, BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { IPC_CHANNELS } from '../../shared/constants';
import {
  ExportRequest,
  AppSettings,
  ExportHistoryItem,
  ClipMetadataRecord,
  ThumbnailCandidateRecord,
  ThumbnailStyleProfileRecord,
  YouTubePublishRequest,
} from '../../shared/types';
import { YouTubeService } from '../services/youtube/youtube.service';
import { GpuDetectionService } from '../services/hardware/gpu-detection.service';
import { FFprobeService } from '../services/video/ffprobe.service';
import { ThumbnailService } from '../services/video/thumbnail.service';
import { DatabaseService } from '../services/storage/database.service';
import { SettingsService } from '../services/storage/settings.service';
import { ExportService } from '../services/export/export.service';
import { PythonServiceManager } from '../services/ai/python-service-manager.service';
import { AnalysisJobManager } from '../services/ai/analysis-job-manager.service';
import { ExportQueueService } from '../services/export/export-queue.service';
import { YouTubePublishService } from '../services/youtube/youtube-publish.service';

export type EnhancedServices = {
  pythonMgr?: PythonServiceManager;
  analysisMgr?: AnalysisJobManager;
  exportQueue?: ExportQueueService;
  youtubePublish?: YouTubePublishService;
};

export function registerIpcHandlers(
  mainWindow: BrowserWindow,
  youtubeService: YouTubeService,
  gpuService: GpuDetectionService,
  ffprobeService: FFprobeService,
  thumbnailService: ThumbnailService,
  dbService: DatabaseService,
  settingsService: SettingsService,
  exportService: ExportService,
  enhanced?: EnhancedServices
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

  if (!enhanced) return;
  const { pythonMgr, analysisMgr, exportQueue, youtubePublish } = enhanced;

  const hydrateThumbnails = (thumbs: ThumbnailCandidateRecord[]): ThumbnailCandidateRecord[] =>
    thumbs.map((t) => {
      if (t.filePath && fs.existsSync(t.filePath)) {
        try {
          const ext = path.extname(t.filePath).toLowerCase() === '.jpg' ? 'jpeg' : 'png';
          const b64 = fs.readFileSync(t.filePath).toString('base64');
          return { ...t, dataUrl: `data:image/${ext};base64,${b64}` };
        } catch {}
      }
      return t;
    });

  // Push real-time analysis, queue, and YouTube upload events to renderer
  analysisMgr?.on('progress', (ev) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ANALYSIS_PROGRESS, ev);
    }
  });

  exportQueue?.on('updated', (items) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(
        IPC_CHANNELS.QUEUE_UPDATED,
        items.map((it: any) => ({ ...it, thumbnails: hydrateThumbnails(it.thumbnails || []) }))
      );
    }
  });

  youtubePublish?.on('progress', (rec) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.YT_UPLOAD_PROGRESS, rec);
    }
  });

  // Local AI Health & Service Startup
  ipcMain.handle(IPC_CHANNELS.AI_HEALTH, async () => {
    return await pythonMgr!.checkHealth();
  });

  ipcMain.handle(IPC_CHANNELS.AI_START_SERVICE, async () => {
    const started = await pythonMgr!.ensureStarted();
    const health = await pythonMgr!.checkHealth();
    return { started, health };
  });

  ipcMain.handle(IPC_CHANNELS.AI_DOWNLOAD_PYANNOTE, async (_, hfToken: string) => {
    const started = await pythonMgr!.ensureStarted();
    if (!started) throw new Error('Python AI service could not be started.');
    return await pythonMgr!.requestJson('POST', '/models/pyannote/download', { hf_token: hfToken }, 300000);
  });

  ipcMain.handle(IPC_CHANNELS.AI_DOWNLOAD_WHISPER, async (_, modelName: string) => {
    const started = await pythonMgr!.ensureStarted();
    if (!started) throw new Error('Python AI service could not be started.');
    return await pythonMgr!.requestJson('POST', '/models/whisper/download', { model_name: modelName }, 600000);
  });

  ipcMain.handle(IPC_CHANNELS.AI_SELECT_LOCAL_MEDIA, async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      title: 'Select Local Livestream Recording (MP4 / MKV / WebM / WAV)',
      filters: [
        { name: 'Media Files', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'wav', 'm4a', 'mp3'] },
      ],
    });
    if (!result.canceled && result.filePaths.length > 0) {
      return result.filePaths[0];
    }
    return null;
  });

  // Analysis Jobs
  ipcMain.handle(IPC_CHANNELS.ANALYSIS_START, async (_, payload) => {
    return await analysisMgr!.startAnalysis(payload);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_LIST, async () => {
    return await analysisMgr!.listJobs();
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_GET, async (_, jobId: string) => {
    return await analysisMgr!.getJobDetails(jobId);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_DELETE, async (_, jobId: string) => {
    return await analysisMgr!.deleteJob(jobId);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_PAUSE, async (_, jobId: string) => {
    return await analysisMgr!.pauseJob(jobId);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_RESUME, async (_, jobId: string) => {
    return await analysisMgr!.resumeJob(jobId);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_CANCEL, async (_, jobId: string) => {
    return await analysisMgr!.cancelJob(jobId);
  });

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_RETRY_STAGE, async (_, { jobId, stageId }) => {
    return await analysisMgr!.retryStage(jobId, stageId);
  });

  ipcMain.handle(
    IPC_CHANNELS.ANALYSIS_SPEAKER_RENAME,
    async (_, { jobId, speakerId, displayName }) => {
      return await analysisMgr!.renameSpeaker(jobId, speakerId, displayName);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ANALYSIS_SPEAKER_SAMPLE,
    async (_, { sampleAudioPath }: { sampleAudioPath?: string }) => {
      if (!sampleAudioPath || !fs.existsSync(sampleAudioPath)) return null;
      const b64 = fs.readFileSync(sampleAudioPath).toString('base64');
      return `data:audio/wav;base64,${b64}`;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ANALYSIS_SEMANTIC_SEARCH,
    async (_, { jobId, query, topK }: { jobId: string; query: string; topK?: number }) => {
      return await analysisMgr!.semanticSearch(jobId, query, topK);
    }
  );

  ipcMain.handle(IPC_CHANNELS.ANALYSIS_TRANSCRIPT_GET, async (_, jobId: string) => {
    try {
      const ok = await pythonMgr!.ensureStarted();
      if (ok) {
        return await pythonMgr!.requestJson('GET', `/jobs/${encodeURIComponent(jobId)}/transcript`);
      }
    } catch {}
    const segments = await dbService.getTranscriptSegments(jobId);
    const speakers = await dbService.getSpeakers(jobId);
    return { segments, speakers };
  });

  // Persistent Export Queue
  ipcMain.handle(IPC_CHANNELS.QUEUE_LIST, async () => {
    const items = await exportQueue!.listItems();
    return items.map((it) => ({ ...it, thumbnails: hydrateThumbnails(it.thumbnails || []) }));
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_ADD, async (_, input) => {
    const item = await exportQueue!.addItem(input);
    return { ...item, thumbnails: hydrateThumbnails(item.thumbnails || []) };
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_UPDATE, async (_, { id, patch }) => {
    const item = await exportQueue!.updateItem(id, patch);
    return { ...item, thumbnails: hydrateThumbnails(item.thumbnails || []) };
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_REMOVE, async (_, id: string) => {
    await exportQueue!.removeItem(id);
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_REORDER, async (_, orderedIds: string[]) => {
    const items = await exportQueue!.reorder(orderedIds);
    return items.map((it) => ({ ...it, thumbnails: hydrateThumbnails(it.thumbnails || []) }));
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_EXPORT_ONE, async (_, id: string) => {
    return await exportQueue!.exportOne(id);
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_EXPORT_ALL, async () => {
    return await exportQueue!.exportAll();
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_PAUSE, async () => {
    return exportQueue!.pauseQueue();
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_RESUME, async () => {
    await exportQueue!.resumeQueue();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.QUEUE_RETRY, async (_, id: string) => {
    return await exportQueue!.retryItem(id);
  });

  // Local Metadata & Thumbnails
  ipcMain.handle(IPC_CHANNELS.METADATA_GENERATE, async (_, { queueItemId }: { queueItemId: string }) => {
    await pythonMgr!.ensureStarted();
    const items = await exportQueue!.listItems();
    const item = items.find((i) => i.id === queueItemId);
    if (!item) throw new Error('Queue item not found');

    const settings = settingsService.getSettings();
    const res = await pythonMgr!.requestJson<any>('POST', '/metadata/generate', {
      title_seed: item.title,
      category: item.category,
      transcript_excerpt: item.transcriptExcerpt,
      explanation: item.aiExplanation,
      speakers: [],
      languages: [],
      ollama_base_url: settings.localAi?.ollamaBaseUrl || 'http://127.0.0.1:11434',
      model: settings.localAi?.primaryReasoningModel || 'qwen3.5:35b-a3b',
      fallback_model: settings.localAi?.secondaryReasoningModel || 'qwen3:14b',
    });

    const record: ClipMetadataRecord = {
      clipId: queueItemId,
      titleSuggestions: res.title_suggestions || [item.title],
      selectedTitle: (res.title_suggestions && res.title_suggestions[0]) || item.title,
      description: res.description || item.aiExplanation,
      tags: res.tags || [],
      hashtags: res.hashtags || [],
      suggestedCategory: res.suggested_youtube_category || 'Gaming',
      modelUsed: res.model_used || 'qwen',
      updatedAt: new Date().toISOString(),
    };
    await dbService.saveClipMetadata(record);
    return record;
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_SAVE, async (_, record: ClipMetadataRecord) => {
    await dbService.saveClipMetadata(record);
    return record;
  });

  ipcMain.handle(
    IPC_CHANNELS.THUMBNAIL_ANALYZE_CHANNEL_STYLE,
    async (_, { channelId, channelTitle, thumbnailUrls }: { channelId: string; channelTitle?: string; thumbnailUrls?: string[] }) => {
      await pythonMgr!.ensureStarted();
      let urls = thumbnailUrls || [];
      let chTitle = channelTitle || '';
      if (urls.length === 0 && channelId) {
        try {
          const fetched = await youtubePublish!.fetchChannelRecentThumbnails(channelId);
          urls = fetched.thumbnailUrls;
          if (!chTitle) chTitle = fetched.channelTitle;
        } catch {}
      }

      const analyzed = await pythonMgr!.requestJson<any>('POST', '/thumbnails/style-profile', {
        channel_id: channelId || 'default_channel',
        channel_title: chTitle,
        thumbnail_urls: urls,
      });

      const profile: ThumbnailStyleProfileRecord = {
        id: `style_${analyzed.channel_id || 'default'}`,
        channelId: analyzed.channel_id || 'default',
        channelTitle: analyzed.channel_title || chTitle || 'Channel Style',
        sampleCount: analyzed.sample_count || 0,
        dominantColors: analyzed.dominant_colors || [],
        avgBrightness: analyzed.avg_brightness ?? 0.45,
        avgContrast: analyzed.avg_contrast ?? 0.65,
        avgSaturation: analyzed.avg_saturation ?? 0.6,
        textPlacement: analyzed.text_placement || '',
        composition: analyzed.composition || '',
        brandingNotes: analyzed.branding_notes || '',
        createdAt: new Date().toISOString(),
      };
      await dbService.saveThumbnailStyleProfile(profile);
      return profile;
    }
  );

  ipcMain.handle(IPC_CHANNELS.THUMBNAIL_LIST_STYLES, async () => {
    return await dbService.listThumbnailStyleProfiles();
  });

  ipcMain.handle(
    IPC_CHANNELS.THUMBNAIL_GENERATE,
    async (_, { queueItemId, styleProfileId }: { queueItemId: string; styleProfileId?: string }) => {
      await pythonMgr!.ensureStarted();
      const items = await exportQueue!.listItems();
      const item = items.find((i) => i.id === queueItemId);
      if (!item) throw new Error('Queue item not found');

      const settings = settingsService.getSettings();
      const thumbCfg = settings.thumbnailGen!;
      const styles = await dbService.listThumbnailStyleProfiles();
      const activeStyle = styles.find((s) => s.id === (styleProfileId || thumbCfg.activeStyleProfileId)) || styles[0];

      const res = await pythonMgr!.requestJson<any>('POST', '/thumbnails/generate', {
        clip_id: queueItemId,
        video_path: item.exportedFilePath || null,
        video_url: item.sourceVideoUrl,
        start_time: item.startTime,
        end_time: item.endTime,
        title: item.metadata?.selectedTitle || item.title,
        category: item.category,
        transcript_excerpt: item.transcriptExcerpt,
        style_profile: activeStyle
          ? {
              dominant_colors: activeStyle.dominantColors,
              composition: activeStyle.composition,
              text_placement: activeStyle.textPlacement,
            }
          : null,
        comfyui_url: thumbCfg.comfyuiEndpoint || 'http://127.0.0.1:8188',
        local_image_model: thumbCfg.localImageModel || '',
        candidate_count: thumbCfg.candidateCount || 4,
        width: thumbCfg.width || 1280,
        height: thumbCfg.height || 720,
        output_format: thumbCfg.format || 'png',
      });

      const candidates: ThumbnailCandidateRecord[] = (res.candidates || []).map((c: any) => ({
        id: c.id,
        clipId: queueItemId,
        filePath: c.file_path,
        sourceFramePath: c.source_frame_path,
        width: c.width,
        height: c.height,
        format: c.format,
        selected: Boolean(c.selected),
        modelUsed: c.model_used,
      }));

      if (candidates.length > 0) {
        await dbService.saveThumbnailCandidates(queueItemId, candidates);
      }

      return {
        available: Boolean(res.available),
        error: res.error || null,
        extractedFrames: res.extracted_frames || [],
        candidates: hydrateThumbnails(candidates),
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.THUMBNAIL_SELECT,
    async (_, { queueItemId, thumbId }: { queueItemId: string; thumbId: string }) => {
      await dbService.selectThumbnailCandidate(queueItemId, thumbId);
      const updated = await dbService.getThumbnailCandidates(queueItemId);
      return hydrateThumbnails(updated);
    }
  );

  // YouTube Data API v3 & OAuth 2.0 Publishing
  ipcMain.handle(IPC_CHANNELS.YT_OAUTH_STATUS, async () => {
    return await youtubePublish!.getStatus();
  });

  ipcMain.handle(
    IPC_CHANNELS.YT_OAUTH_CONNECT,
    async (_, { clientId, clientSecret }: { clientId?: string; clientSecret?: string } = {}) => {
      return await youtubePublish!.connectOAuth(clientId, clientSecret);
    }
  );

  ipcMain.handle(IPC_CHANNELS.YT_OAUTH_DISCONNECT, async () => {
    return await youtubePublish!.disconnect();
  });

  ipcMain.handle(IPC_CHANNELS.YT_CHANNELS_LIST, async () => {
    return await youtubePublish!.fetchChannels();
  });

  ipcMain.handle(IPC_CHANNELS.YT_PLAYLISTS_LIST, async () => {
    return await youtubePublish!.fetchPlaylists();
  });

  ipcMain.handle(IPC_CHANNELS.YT_CHANNEL_RECENT_THUMBS, async (_, channelId: string) => {
    return await youtubePublish!.fetchChannelRecentThumbnails(channelId);
  });

  ipcMain.handle(IPC_CHANNELS.YT_UPLOAD_START, async (_, req: YouTubePublishRequest) => {
    return await youtubePublish!.publishClip(req);
  });

  ipcMain.handle(IPC_CHANNELS.YT_UPLOAD_RETRY, async (_, req: YouTubePublishRequest) => {
    return await youtubePublish!.publishClip(req);
  });
}
