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
  AiServiceHealth,
  AnalysisJobSummary,
  AnalysisProgressEvent,
  HighlightCandidate,
  SpeakerProfile,
  TranscriptSegment,
  AudioEventRecord,
  ExportQueueItem,
  YouTubeChannelInfo,
  YouTubePlaylistInfo,
  YouTubeUploadRecord,
} from '../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../shared/constants';

export type AppTab =
  | 'home'
  | 'editor'
  | 'discovery'
  | 'analysis_history'
  | 'queue'
  | 'history'
  | 'settings'
  | 'about';

interface AppState {
  // Navigation
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;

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

  // Local AI Health & Highlight Discovery
  aiHealth: AiServiceHealth | null;
  fetchAiHealth: () => Promise<void>;
  startAiService: () => Promise<void>;
  analysisJobs: AnalysisJobSummary[];
  activeAnalysisJobId: string | null;
  analysisProgress: AnalysisProgressEvent | null;
  analysisCandidates: HighlightCandidate[];
  analysisSpeakers: SpeakerProfile[];
  analysisTranscript: TranscriptSegment[];
  analysisAudioEvents: AudioEventRecord[];
  analysisError: string | null;
  isStartingAnalysis: boolean;
  loadAnalysisJobs: () => Promise<void>;
  selectAnalysisJob: (jobId: string) => Promise<void>;
  deleteAnalysisJob: (jobId: string) => Promise<void>;
  startAnalysis: (payload: {
    videoUrl: string;
    localMediaPath?: string;
    userPrompt?: string;
    languageHint?: 'auto' | 'en' | 'hi' | 'gu';
  }) => Promise<void>;
  pauseAnalysis: () => Promise<void>;
  resumeAnalysis: () => Promise<void>;
  cancelAnalysis: () => Promise<void>;
  retryAnalysisStage: (stageId?: string) => Promise<void>;
  renameSpeaker: (speakerId: string, displayName: string) => Promise<void>;

  // Persistent Export Queue
  exportQueue: ExportQueueItem[];
  selectedQueueItemId: string | null;
  setSelectedQueueItemId: (id: string | null) => void;
  loadExportQueue: () => Promise<void>;
  addToExportQueue: (input: any) => Promise<ExportQueueItem>;
  updateQueueItem: (id: string, patch: Partial<ExportQueueItem>) => Promise<void>;
  removeFromExportQueue: (id: string) => Promise<void>;
  reorderExportQueue: (orderedIds: string[]) => Promise<void>;
  exportQueueOne: (id: string) => Promise<void>;
  exportQueueAll: () => Promise<void>;
  pauseExportQueue: () => Promise<void>;
  resumeExportQueue: () => Promise<void>;
  retryExportQueueItem: (id: string) => Promise<void>;

  // YouTube OAuth & Publishing
  ytConnected: boolean;
  ytClientIdConfigured: boolean;
  ytChannels: YouTubeChannelInfo[];
  ytPlaylists: YouTubePlaylistInfo[];
  ytUploadProgress: Record<string, YouTubeUploadRecord>;
  loadYouTubeStatus: () => Promise<void>;
  connectYouTube: (clientId?: string, clientSecret?: string) => Promise<void>;
  disconnectYouTube: () => Promise<void>;
  loadYouTubePlaylists: () => Promise<void>;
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

  // Local AI Health & Highlight Discovery
  aiHealth: null,
  fetchAiHealth: async () => {
    try {
      const health = await window.electronAPI.getAiHealth();
      set({ aiHealth: health });
    } catch (err) {
      console.warn('Failed checking AI health:', err);
    }
  },
  startAiService: async () => {
    try {
      const res = await window.electronAPI.startAiService();
      set({ aiHealth: res.health });
    } catch (err: any) {
      set({ analysisError: err.message || 'Failed to start local Python AI service' });
    }
  },
  analysisJobs: [],
  activeAnalysisJobId: null,
  analysisProgress: null,
  analysisCandidates: [],
  analysisSpeakers: [],
  analysisTranscript: [],
  analysisAudioEvents: [],
  analysisError: null,
  isStartingAnalysis: false,
  loadAnalysisJobs: async () => {
    try {
      const jobs = await window.electronAPI.listAnalysisJobs();
      set({ analysisJobs: jobs });
      if (!get().activeAnalysisJobId && jobs.length > 0) {
        await get().selectAnalysisJob(jobs[0].jobId);
      }
    } catch (err) {
      console.warn('Failed loading analysis jobs:', err);
    }
  },
  selectAnalysisJob: async (jobId: string) => {
    try {
      const details = await window.electronAPI.getAnalysisJob(jobId);
      let transcript: TranscriptSegment[] = details.transcript || [];
      if (transcript.length === 0) {
        try {
          const tr = await window.electronAPI.getTranscript(jobId);
          transcript = tr.segments || [];
        } catch {}
      }
      set({
        activeAnalysisJobId: jobId,
        analysisProgress: details.progress || null,
        analysisCandidates: details.candidates || [],
        analysisSpeakers: details.speakers || [],
        analysisTranscript: transcript,
        analysisAudioEvents: details.audio_events || [],
        analysisError: details.job?.error || null,
      });
    } catch (err: any) {
      set({ analysisError: err.message || 'Failed loading analysis job' });
    }
  },
  deleteAnalysisJob: async (jobId: string) => {
    await window.electronAPI.deleteAnalysisJob(jobId);
    const remaining = get().analysisJobs.filter((j) => j.jobId !== jobId);
    set({
      analysisJobs: remaining,
      ...(get().activeAnalysisJobId === jobId
        ? {
            activeAnalysisJobId: remaining[0]?.jobId || null,
            analysisProgress: null,
            analysisCandidates: [],
            analysisSpeakers: [],
            analysisTranscript: [],
            analysisAudioEvents: [],
          }
        : {}),
    });
    if (remaining[0]?.jobId && get().activeAnalysisJobId === remaining[0].jobId) {
      await get().selectAnalysisJob(remaining[0].jobId);
    }
  },
  startAnalysis: async (payload) => {
    set({ isStartingAnalysis: true, analysisError: null });
    try {
      const res = await window.electronAPI.startAnalysis(payload);
      set({
        isStartingAnalysis: false,
        activeAnalysisJobId: res.jobId,
        analysisProgress: res.progress,
        analysisCandidates: [],
        analysisSpeakers: [],
        analysisTranscript: [],
        analysisAudioEvents: [],
      });
      await get().loadAnalysisJobs();
    } catch (err: any) {
      set({
        isStartingAnalysis: false,
        analysisError: err.message || 'Failed to start livestream analysis',
      });
    }
  },
  pauseAnalysis: async () => {
    const { activeAnalysisJobId } = get();
    if (activeAnalysisJobId) {
      await window.electronAPI.pauseAnalysis(activeAnalysisJobId);
    }
  },
  resumeAnalysis: async () => {
    const { activeAnalysisJobId } = get();
    if (activeAnalysisJobId) {
      const progress = await window.electronAPI.resumeAnalysis(activeAnalysisJobId);
      set({ analysisProgress: progress, analysisError: null });
    }
  },
  cancelAnalysis: async () => {
    const { activeAnalysisJobId } = get();
    if (activeAnalysisJobId) {
      await window.electronAPI.cancelAnalysis(activeAnalysisJobId);
    }
  },
  retryAnalysisStage: async (stageId?: string) => {
    const { activeAnalysisJobId } = get();
    if (activeAnalysisJobId) {
      const progress = await window.electronAPI.retryAnalysisStage(activeAnalysisJobId, stageId);
      set({ analysisProgress: progress, analysisError: null });
    }
  },
  renameSpeaker: async (speakerId: string, displayName: string) => {
    const { activeAnalysisJobId } = get();
    if (!activeAnalysisJobId) return;
    const updated = await window.electronAPI.renameSpeaker(activeAnalysisJobId, speakerId, displayName);
    set((state) => ({
      analysisSpeakers: state.analysisSpeakers.map((s) => (s.id === speakerId ? updated : s)),
    }));
    await get().selectAnalysisJob(activeAnalysisJobId);
  },

  // Persistent Export Queue
  exportQueue: [],
  selectedQueueItemId: null,
  setSelectedQueueItemId: (id) => set({ selectedQueueItemId: id }),
  loadExportQueue: async () => {
    try {
      const items = await window.electronAPI.listExportQueue();
      set((state) => ({
        exportQueue: items,
        selectedQueueItemId:
          state.selectedQueueItemId && items.some((i: ExportQueueItem) => i.id === state.selectedQueueItemId)
            ? state.selectedQueueItemId
            : items[0]?.id || null,
      }));
    } catch (err) {
      console.warn('Failed loading export queue:', err);
    }
  },
  addToExportQueue: async (input) => {
    const item = await window.electronAPI.addToExportQueue(input);
    await get().loadExportQueue();
    set({ selectedQueueItemId: item.id });
    return item;
  },
  updateQueueItem: async (id, patch) => {
    await window.electronAPI.updateQueueItem(id, patch);
    await get().loadExportQueue();
  },
  removeFromExportQueue: async (id) => {
    await window.electronAPI.removeFromExportQueue(id);
    await get().loadExportQueue();
  },
  reorderExportQueue: async (orderedIds) => {
    const items = await window.electronAPI.reorderExportQueue(orderedIds);
    set({ exportQueue: items });
  },
  exportQueueOne: async (id) => {
    await window.electronAPI.exportQueueOne(id);
    await get().loadExportQueue();
    await get().loadHistory();
  },
  exportQueueAll: async () => {
    await window.electronAPI.exportQueueAll();
    await get().loadExportQueue();
    await get().loadHistory();
  },
  pauseExportQueue: async () => {
    await window.electronAPI.pauseExportQueue();
  },
  resumeExportQueue: async () => {
    await window.electronAPI.resumeExportQueue();
    await get().loadExportQueue();
  },
  retryExportQueueItem: async (id) => {
    await window.electronAPI.retryExportQueueItem(id);
    await get().loadExportQueue();
    await get().loadHistory();
  },

  // YouTube OAuth & Publishing
  ytConnected: false,
  ytClientIdConfigured: false,
  ytChannels: [],
  ytPlaylists: [],
  ytUploadProgress: {},
  loadYouTubeStatus: async () => {
    try {
      const status = await window.electronAPI.getYouTubeOAuthStatus();
      set({
        ytConnected: status.connected,
        ytClientIdConfigured: status.clientIdConfigured,
        ytChannels: status.channels,
      });
    } catch {}
  },
  connectYouTube: async (clientId?: string, clientSecret?: string) => {
    const res = await window.electronAPI.connectYouTubeOAuth(clientId, clientSecret);
    set({ ytConnected: res.connected, ytChannels: res.channels });
    await get().loadYouTubePlaylists();
  },
  disconnectYouTube: async () => {
    await window.electronAPI.disconnectYouTubeOAuth();
    set({ ytConnected: false, ytChannels: [], ytPlaylists: [] });
  },
  loadYouTubePlaylists: async () => {
    try {
      const lists = await window.electronAPI.listYouTubePlaylists();
      set({ ytPlaylists: lists });
    } catch {}
  },
}));
