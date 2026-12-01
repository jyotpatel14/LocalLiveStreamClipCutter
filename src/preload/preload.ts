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
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
