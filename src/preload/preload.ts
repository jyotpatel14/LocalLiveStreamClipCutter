import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/constants';
import {
  VideoMetadata,
  ExportRequest,
  ExportResult,
  ExportProgress,
  ExportHistoryItem,
  HardwareInfo,
  AppSettings,
  TimelineThumbnail,
  AiServiceHealth,
  AnalysisProgressEvent,
  AnalysisJobSummary,
  SpeakerProfile,
  ExportQueueItem,
  ClipMetadataRecord,
  ThumbnailCandidateRecord,
  ThumbnailStyleProfileRecord,
  YouTubeChannelInfo,
  YouTubePlaylistInfo,
  YouTubePublishRequest,
  YouTubeUploadRecord,
} from '../shared/types';
import { ProbeResult } from '../main/services/video/ffprobe.service';

export const electronAPI = {
  // YouTube
  inspectVideo: (url: string): Promise<VideoMetadata> =>
    ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_INSPECT, url),

  getStreamUrls: (url: string, formatId?: string): Promise<{ videoUrl: string; audioUrl?: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_GET_STREAM_URL, { url, formatId }),

  generateThumbnails: (
    sourceUrl: string,
    duration: number,
    count?: number
  ): Promise<TimelineThumbnail[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_TIMELINE_THUMBNAILS, { sourceUrl, duration, count }),

  probeFile: (filePath: string): Promise<ProbeResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.PROBE_FILE, filePath),

  // Hardware
  getHardwareInfo: (forceRefresh?: boolean): Promise<HardwareInfo> =>
    ipcRenderer.invoke(IPC_CHANNELS.HARDWARE_GET_INFO, forceRefresh),

  // Export
  startExport: (jobId: string, request: ExportRequest): Promise<ExportResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_START, { jobId, request }),

  cancelExport: (jobId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CANCEL, jobId),

  onExportProgress: (callback: (progress: ExportProgress) => void) => {
    const listener = (_: any, progress: ExportProgress) => callback(progress);
    ipcRenderer.on(IPC_CHANNELS.EXPORT_PROGRESS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EXPORT_PROGRESS, listener);
    };
  },

  openFile: (filePath: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_OPEN_FILE, filePath),

  openFolder: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_OPEN_FOLDER, filePath),

  selectExportDirectory: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SELECT_DIRECTORY),

  // Settings
  getSettings: (): Promise<AppSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),

  updateSettings: (partial: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, partial),

  // History
  getHistory: (): Promise<ExportHistoryItem[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET),

  deleteHistory: (id: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DELETE, id),

  clearHistory: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_CLEAR),

  // Local AI Health & Analysis
  getAiHealth: (): Promise<AiServiceHealth> =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_HEALTH),

  startAiService: (): Promise<{ started: boolean; health: AiServiceHealth }> =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_START_SERVICE),

  downloadPyannoteWeights: (hfToken: string): Promise<{ cached: boolean; model: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_DOWNLOAD_PYANNOTE, hfToken),

  downloadWhisperWeights: (modelName: string): Promise<{ cached: boolean; model: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_DOWNLOAD_WHISPER, modelName),

  selectLocalMedia: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_SELECT_LOCAL_MEDIA),

  startAnalysis: (payload: {
    videoUrl: string;
    localMediaPath?: string;
    userPrompt?: string;
    languageHint?: 'auto' | 'en' | 'hi' | 'gu';
    title?: string;
    channel?: string;
    durationSeconds?: number;
  }): Promise<{ jobId: string; progress: AnalysisProgressEvent }> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_START, payload),

  listAnalysisJobs: (): Promise<AnalysisJobSummary[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_LIST),

  getAnalysisJob: (jobId: string): Promise<any> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_GET, jobId),

  deleteAnalysisJob: (jobId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_DELETE, jobId),

  pauseAnalysis: (jobId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_PAUSE, jobId),

  resumeAnalysis: (jobId: string): Promise<AnalysisProgressEvent> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_RESUME, jobId),

  cancelAnalysis: (jobId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_CANCEL, jobId),

  retryAnalysisStage: (jobId: string, stageId?: string): Promise<AnalysisProgressEvent> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_RETRY_STAGE, { jobId, stageId }),

  onAnalysisProgress: (callback: (progress: AnalysisProgressEvent) => void) => {
    const listener = (_: any, progress: AnalysisProgressEvent) => callback(progress);
    ipcRenderer.on(IPC_CHANNELS.ANALYSIS_PROGRESS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.ANALYSIS_PROGRESS, listener);
    };
  },

  renameSpeaker: (jobId: string, speakerId: string, displayName: string): Promise<SpeakerProfile> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_SPEAKER_RENAME, { jobId, speakerId, displayName }),

  getSpeakerSampleAudio: (sampleAudioPath?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_SPEAKER_SAMPLE, { sampleAudioPath }),

  semanticSearchTranscript: (jobId: string, query: string, topK?: number): Promise<any[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_SEMANTIC_SEARCH, { jobId, query, topK }),

  getTranscript: (jobId: string): Promise<{ segments: any[]; speakers: SpeakerProfile[] }> =>
    ipcRenderer.invoke(IPC_CHANNELS.ANALYSIS_TRANSCRIPT_GET, jobId),

  // Persistent Export Queue
  listExportQueue: (): Promise<ExportQueueItem[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_LIST),

  addToExportQueue: (input: any): Promise<ExportQueueItem> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_ADD, input),

  updateQueueItem: (id: string, patch: Partial<ExportQueueItem>): Promise<ExportQueueItem> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_UPDATE, { id, patch }),

  removeFromExportQueue: (id: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_REMOVE, id),

  reorderExportQueue: (orderedIds: string[]): Promise<ExportQueueItem[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_REORDER, orderedIds),

  exportQueueOne: (id: string): Promise<ExportQueueItem> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_EXPORT_ONE, id),

  exportQueueAll: (): Promise<ExportQueueItem[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_EXPORT_ALL),

  pauseExportQueue: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_PAUSE),

  resumeExportQueue: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_RESUME),

  retryExportQueueItem: (id: string): Promise<ExportQueueItem> =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_RETRY, id),

  onQueueUpdated: (callback: (items: ExportQueueItem[]) => void) => {
    const listener = (_: any, items: ExportQueueItem[]) => callback(items);
    ipcRenderer.on(IPC_CHANNELS.QUEUE_UPDATED, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.QUEUE_UPDATED, listener);
    };
  },

  // Local Metadata & Thumbnails
  generateClipMetadata: (queueItemId: string): Promise<ClipMetadataRecord> =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_GENERATE, { queueItemId }),

  saveClipMetadata: (record: ClipMetadataRecord): Promise<ClipMetadataRecord> =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_SAVE, record),

  analyzeChannelThumbnailStyle: (payload: {
    channelId: string;
    channelTitle?: string;
    thumbnailUrls?: string[];
  }): Promise<ThumbnailStyleProfileRecord> =>
    ipcRenderer.invoke(IPC_CHANNELS.THUMBNAIL_ANALYZE_CHANNEL_STYLE, payload),

  listThumbnailStyleProfiles: (): Promise<ThumbnailStyleProfileRecord[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.THUMBNAIL_LIST_STYLES),

  generateLocalThumbnails: (
    queueItemId: string,
    styleProfileId?: string
  ): Promise<{
    available: boolean;
    error: string | null;
    extractedFrames: string[];
    candidates: ThumbnailCandidateRecord[];
  }> => ipcRenderer.invoke(IPC_CHANNELS.THUMBNAIL_GENERATE, { queueItemId, styleProfileId }),

  selectThumbnailCandidate: (
    queueItemId: string,
    thumbId: string
  ): Promise<ThumbnailCandidateRecord[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.THUMBNAIL_SELECT, { queueItemId, thumbId }),

  // YouTube Publishing & OAuth 2.0
  getYouTubeOAuthStatus: (): Promise<{
    connected: boolean;
    clientIdConfigured: boolean;
    channels: YouTubeChannelInfo[];
  }> => ipcRenderer.invoke(IPC_CHANNELS.YT_OAUTH_STATUS),

  connectYouTubeOAuth: (
    clientId?: string,
    clientSecret?: string
  ): Promise<{ connected: boolean; channels: YouTubeChannelInfo[] }> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_OAUTH_CONNECT, { clientId, clientSecret }),

  disconnectYouTubeOAuth: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_OAUTH_DISCONNECT),

  listYouTubeChannels: (): Promise<YouTubeChannelInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_CHANNELS_LIST),

  listYouTubePlaylists: (): Promise<YouTubePlaylistInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_PLAYLISTS_LIST),

  publishYouTubeClip: (req: YouTubePublishRequest): Promise<YouTubeUploadRecord> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_UPLOAD_START, req),

  retryYouTubeUpload: (req: YouTubePublishRequest): Promise<YouTubeUploadRecord> =>
    ipcRenderer.invoke(IPC_CHANNELS.YT_UPLOAD_RETRY, req),

  onYouTubeUploadProgress: (callback: (rec: YouTubeUploadRecord) => void) => {
    const listener = (_: any, rec: YouTubeUploadRecord) => callback(rec);
    ipcRenderer.on(IPC_CHANNELS.YT_UPLOAD_PROGRESS, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.YT_UPLOAD_PROGRESS, listener);
    };
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
