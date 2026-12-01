import { create } from 'zustand';
import {
  VideoMetadata,
  HardwareInfo,
  AppSettings,
  ExportHistoryItem,
  ExportProgress,
  ExportResult,
  ExportMode,
  ExportContainer,
  TimelineThumbnail,
} from '../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../shared/constants';

interface AppState {
  // Navigation
  activeTab: 'home' | 'editor' | 'history' | 'settings' | 'about';
  setActiveTab: (tab: 'home' | 'editor' | 'history' | 'settings' | 'about') => void;

  // Video data
  inputUrl: string;
  setInputUrl: (url: string) => void;
  isLoadingVideo: boolean;
  videoError: string | null;
  videoMetadata: VideoMetadata | null;
  streamUrl: string | null;
  loadVideo: (url: string) => Promise<void>;
  resetVideo: () => void;

  // Clip selection
  startTime: number;
  endTime: number;
  setStartTime: (time: number) => void;
  setEndTime: (time: number) => void;
  setClipBounds: (start: number, end: number) => void;

  // Player controls
  currentTime: number;
  setCurrentTime: (time: number) => void;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  volume: number;
  setVolume: (vol: number) => void;
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
  loopRegion: boolean;
  setLoopRegion: (loop: boolean) => void;
  playRegionOnly: boolean;
  setPlayRegionOnly: (val: boolean) => void;

  // Timeline
  timelineZoom: number;
  setTimelineZoom: (zoom: number) => void;
  thumbnails: TimelineThumbnail[];
  isLoadingThumbnails: boolean;
  loadThumbnails: () => Promise<void>;

  // Hardware
  hardwareInfo: HardwareInfo | null;
  fetchHardwareInfo: () => Promise<void>;

  // Settings
  settings: AppSettings;
  loadSettings: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;

  // Export
  isExportModalOpen: boolean;
  setIsExportModalOpen: (open: boolean) => void;
  exportMode: ExportMode;
  setExportMode: (mode: ExportMode) => void;
  exportContainer: ExportContainer;
  setExportContainer: (container: ExportContainer) => void;
  selectedResolution: string;
  setSelectedResolution: (res: string) => void;
  selectedFps: number;
  setSelectedFps: (fps: number) => void;
  customFilename: string;
  setCustomFilename: (name: string) => void;
  isExporting: boolean;
  activeJobId: string | null;
  exportProgress: ExportProgress | null;
  exportResult: ExportResult | null;
  startExport: () => Promise<void>;
  cancelExport: () => Promise<void>;

  // History
  history: ExportHistoryItem[];
  loadHistory: () => Promise<void>;
  deleteHistoryItem: (id: string) => Promise<void>;
  clearHistory: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: 'home',
  setActiveTab: (tab) => set({ activeTab: tab }),

  inputUrl: '',
  setInputUrl: (url) => set({ inputUrl: url, videoError: null }),
  isLoadingVideo: false,
  videoError: null,
  videoMetadata: null,
  streamUrl: null,

  loadVideo: async (url: string) => {
    if (!url.trim()) return;
    set({ isLoadingVideo: true, videoError: null });

    try {
      const metadata = await window.electronAPI.inspectVideo(url);
      const totalDur = metadata.duration || 60;
      const initialEnd = Math.min(totalDur, 30);

      // Fetch stream URL for preview if not present
      let streamUrl = metadata.previewUrl || '';
      if (!streamUrl) {
        try {
          const res = await window.electronAPI.getStreamUrls(url);
          streamUrl = res.videoUrl;
        } catch {}
      }

      set({
        videoMetadata: metadata,
        streamUrl,
        startTime: 0,
        endTime: initialEnd,
        currentTime: 0,
        isPlaying: false,
        selectedResolution: metadata.resolutions[0] || '1080p',
        selectedFps: metadata.frameRates[0] || 30,
        customFilename: '',
        isLoadingVideo: false,
        activeTab: 'editor',
      });

      // Trigger background timeline thumbnail generation
      get().loadThumbnails();
    } catch (err: any) {
      set({
        isLoadingVideo: false,
        videoError: err.message || 'Failed to load video metadata',
      });
    }
  },

  resetVideo: () =>
    set({
      videoMetadata: null,
      streamUrl: null,
      thumbnails: [],
      startTime: 0,
      endTime: 0,
      currentTime: 0,
      isPlaying: false,
      videoError: null,
    }),

  startTime: 0,
  endTime: 30,
  setStartTime: (time) => {
    const { endTime, videoMetadata } = get();
    const maxDur = videoMetadata?.duration || 10000;
    const boundedStart = Math.max(0, Math.min(time, maxDur));
    const finalEnd = Math.max(boundedStart + 0.1, endTime);
    set({ startTime: boundedStart, endTime: finalEnd });
  },
  setEndTime: (time) => {
    const { startTime, videoMetadata } = get();
    const maxDur = videoMetadata?.duration || 10000;
    const boundedEnd = Math.min(maxDur, Math.max(time, startTime + 0.1));
    set({ endTime: boundedEnd });
  },
  setClipBounds: (start, end) => {
    const { videoMetadata } = get();
    const maxDur = videoMetadata?.duration || 10000;
    const validStart = Math.max(0, Math.min(start, maxDur));
    const validEnd = Math.min(maxDur, Math.max(end, validStart + 0.1));
    set({ startTime: validStart, endTime: validEnd });
  },

  currentTime: 0,
  setCurrentTime: (time) => set({ currentTime: time }),
  isPlaying: false,
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  playbackRate: 1,
  setPlaybackRate: (rate) => set({ playbackRate: rate }),
  volume: 1,
  setVolume: (vol) => set({ volume: vol }),
  isMuted: false,
  setIsMuted: (muted) => set({ isMuted: muted }),
  loopRegion: false,
  setLoopRegion: (loop) => set({ loopRegion: loop }),
  playRegionOnly: false,
  setPlayRegionOnly: (val) => set({ playRegionOnly: val }),

  timelineZoom: 1,
  setTimelineZoom: (zoom) => set({ timelineZoom: Math.max(1, Math.min(zoom, 10)) }),
  thumbnails: [],
  isLoadingThumbnails: false,
  loadThumbnails: async () => {
    const { streamUrl, videoMetadata } = get();
    if (!streamUrl || !videoMetadata || videoMetadata.duration <= 0) return;

    set({ isLoadingThumbnails: true });
    try {
      const thumbs = await window.electronAPI.generateThumbnails(
        streamUrl,
        videoMetadata.duration,
        14
      );
      set({ thumbnails: thumbs, isLoadingThumbnails: false });
    } catch {
      set({ isLoadingThumbnails: false });
    }
  },

  hardwareInfo: null,
  fetchHardwareInfo: async () => {
    try {
      const info = await window.electronAPI.getHardwareInfo();
      set({ hardwareInfo: info });
    } catch (err) {
      console.warn('Failed to retrieve hardware info:', err);
    }
  },

  settings: DEFAULT_SETTINGS,
  loadSettings: async () => {
    try {
      const settings = await window.electronAPI.getSettings();
      set({
        settings,
        exportMode: settings.preferLossless ? 'lossless' : 'frame_accurate',
        exportContainer: settings.defaultFormat || 'mp4',
      });
    } catch (err) {
      console.warn('Failed to load settings:', err);
    }
  },
  updateSettings: async (partial) => {
    try {
      const updated = await window.electronAPI.updateSettings(partial);
      set({ settings: updated });
    } catch (err) {
      console.error('Failed to update settings:', err);
    }
  },

  isExportModalOpen: false,
  setIsExportModalOpen: (open) => set({ isExportModalOpen: open }),
  exportMode: 'lossless',
  setExportMode: (mode) => set({ exportMode: mode }),
  exportContainer: 'mp4',
  setExportContainer: (container) => set({ exportContainer: container }),
  selectedResolution: '1080p',
  setSelectedResolution: (res) => set({ selectedResolution: res }),
  selectedFps: 30,
  setSelectedFps: (fps) => set({ selectedFps: fps }),
  customFilename: '',
  setCustomFilename: (name) => set({ customFilename: name }),
  isExporting: false,
  activeJobId: null,
  exportProgress: null,
  exportResult: null,

  startExport: async () => {
    const {
      videoMetadata,
      startTime,
      endTime,
      exportMode,
      exportContainer,
      selectedResolution,
      selectedFps,
      customFilename,
      settings,
      hardwareInfo,
    } = get();

    if (!videoMetadata) return;

    const jobId = `job_${Date.now()}`;
    set({
      isExporting: true,
      activeJobId: jobId,
      exportResult: null,
      exportProgress: {
        jobId,
        stage: 'idle',
        stageMessage: 'Preparing export request...',
        percent: 0,
        processedSeconds: 0,
        totalDurationSeconds: endTime - startTime,
        activeProcessingMethod:
          exportMode === 'lossless'
            ? 'Lossless Stream Copy'
            : hardwareInfo?.gpuName || 'Hardware Accelerated',
      },
    });

    try {
      // Prioritize direct HTTPS DASH formats over HLS (m3u8) manifests for instant byte-range extraction
      const matchedFormat =
        videoMetadata.formats.find(
          (f) =>
            f.resolution === selectedResolution &&
            f.hasVideo &&
            f.protocol !== 'm3u8_native' &&
            f.protocol !== 'm3u8'
        ) ||
        videoMetadata.formats.find(
          (f) => f.resolution === selectedResolution && f.hasVideo
        );

      const result = await window.electronAPI.startExport(jobId, {
        videoUrl: videoMetadata.webpageUrl || videoMetadata.url,
        videoId: videoMetadata.id,
        title: videoMetadata.title,
        startTime,
        endTime,
        mode: exportMode,
        container: exportContainer,
        selectedFormatId: matchedFormat?.formatId,
        targetResolution: selectedResolution,
        targetFps: selectedFps,
        outputDirectory: settings.defaultExportDirectory || process.cwd(),
        customFilename,
        preserveAudioQuality: true,
      });

      set({
        isExporting: false,
        activeJobId: null,
        exportResult: result,
      });
      get().loadHistory();
    } catch (err: any) {
      set({
        isExporting: false,
        activeJobId: null,
        exportProgress: {
          jobId,
          stage: 'failed',
          stageMessage: err.message || 'Export error',
          percent: 0,
          processedSeconds: 0,
          totalDurationSeconds: endTime - startTime,
          activeProcessingMethod: '',
          error: err.message,
        },
      });
    }
  },

  cancelExport: async () => {
    const { activeJobId } = get();
    if (activeJobId) {
      await window.electronAPI.cancelExport(activeJobId);
      set({ isExporting: false, activeJobId: null });
    }
  },

  history: [],
  loadHistory: async () => {
    try {
      const items = await window.electronAPI.getHistory();
      set({ history: items });
    } catch (err) {
      console.warn('Failed to load history:', err);
    }
  },
  deleteHistoryItem: async (id: string) => {
    try {
      await window.electronAPI.deleteHistory(id);
      get().loadHistory();
    } catch (err) {
      console.error('Failed to delete history item:', err);
    }
  },
  clearHistory: async () => {
    try {
      await window.electronAPI.clearHistory();
      set({ history: [] });
    } catch (err) {
      console.error('Failed to clear history:', err);
    }
  },
}));
