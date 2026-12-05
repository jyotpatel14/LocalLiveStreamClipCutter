import { AppSettings } from '../types';

export const HIGHLIGHT_CATEGORIES = [
  'Jumpscare',
  'Funny moment',
  'Unexpected event',
  'Rage / frustration',
  'Celebration',
  'Epic gameplay',
  'Boss fight',
  'Discord interaction',
  'Argument',
  'Interesting conversation',
  'Emotional reaction',
  'Other',
] as const;

export const ANALYSIS_STAGES = [
  { id: 'initializing', label: 'Initializing analysis' },
  { id: 'retrieving_audio', label: 'Retrieving livestream audio' },
  { id: 'extracting_audio', label: 'Extracting audio' },
  { id: 'preparing_chunks', label: 'Preparing audio chunks' },
  { id: 'voice_activity', label: 'Detecting voice activity' },
  { id: 'transcription', label: 'Transcribing speech' },
  { id: 'speaker_diarization', label: 'Detecting speakers' },
  { id: 'acoustic_analysis', label: 'Analyzing acoustic features' },
  { id: 'audio_events', label: 'Classifying audio events' },
  { id: 'combining_segments', label: 'Combining transcript segments' },
  { id: 'conversation_context', label: 'Understanding conversation context' },
  { id: 'user_context_prompt', label: 'Applying user context prompt' },
  { id: 'discovering_highlights', label: 'Discovering candidate highlights' },
  { id: 'ranking_candidates', label: 'Ranking candidates' },
  { id: 'finalizing', label: 'Finalizing recommendations' },
] as const;

export const IPC_CHANNELS = {
  // YouTube & Video
  YOUTUBE_INSPECT: 'youtube:inspect',
  YOUTUBE_GET_STREAM_URL: 'youtube:get-stream-url',
  GENERATE_TIMELINE_THUMBNAILS: 'video:generate-timeline-thumbnails',
  PROBE_FILE: 'video:probe-file',

  // Hardware
  HARDWARE_GET_INFO: 'hardware:get-info',
  HARDWARE_BENCHMARK: 'hardware:benchmark',

  // Export
  EXPORT_START: 'export:start',
  EXPORT_CANCEL: 'export:cancel',
  EXPORT_PROGRESS: 'export:progress', // push from main -> renderer
  EXPORT_OPEN_FILE: 'export:open-file',
  EXPORT_OPEN_FOLDER: 'export:open-folder',
  EXPORT_SELECT_DIRECTORY: 'export:select-directory',

  // Storage / History / Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  HISTORY_GET: 'history:get',
  HISTORY_ADD: 'history:add',
  HISTORY_DELETE: 'history:delete',
  HISTORY_CLEAR: 'history:clear',

  // App info
  APP_GET_PATHS: 'app:get-paths',

  // Local AI Service & Analysis Jobs
  AI_HEALTH: 'ai:health',
  AI_START_SERVICE: 'ai:start-service',
  AI_SELECT_LOCAL_MEDIA: 'ai:select-local-media',
  AI_DOWNLOAD_PYANNOTE: 'ai:download-pyannote',
  AI_DOWNLOAD_WHISPER: 'ai:download-whisper',
  ANALYSIS_START: 'analysis:start',
  ANALYSIS_LIST: 'analysis:list',
  ANALYSIS_GET: 'analysis:get',
  ANALYSIS_DELETE: 'analysis:delete',
  ANALYSIS_PAUSE: 'analysis:pause',
  ANALYSIS_RESUME: 'analysis:resume',
  ANALYSIS_CANCEL: 'analysis:cancel',
  ANALYSIS_RETRY_STAGE: 'analysis:retry-stage',
  ANALYSIS_PROGRESS: 'analysis:progress', // push main -> renderer
  ANALYSIS_SPEAKER_RENAME: 'analysis:speaker-rename',
  ANALYSIS_SPEAKER_SAMPLE: 'analysis:speaker-sample',
  ANALYSIS_SEMANTIC_SEARCH: 'analysis:semantic-search',
  ANALYSIS_TRANSCRIPT_GET: 'analysis:transcript-get',

  // Persistent Export Queue
  QUEUE_LIST: 'queue:list',
  QUEUE_ADD: 'queue:add',
  QUEUE_UPDATE: 'queue:update',
  QUEUE_REMOVE: 'queue:remove',
  QUEUE_REORDER: 'queue:reorder',
  QUEUE_EXPORT_ONE: 'queue:export-one',
  QUEUE_EXPORT_ALL: 'queue:export-all',
  QUEUE_PAUSE: 'queue:pause',
  QUEUE_RESUME: 'queue:resume',
  QUEUE_RETRY: 'queue:retry',
  QUEUE_UPDATED: 'queue:updated', // push main -> renderer

  // Local Metadata & Thumbnail Studio
  METADATA_GENERATE: 'metadata:generate',
  METADATA_SAVE: 'metadata:save',
  THUMBNAIL_ANALYZE_CHANNEL_STYLE: 'thumbnail:analyze-channel-style',
  THUMBNAIL_LIST_STYLES: 'thumbnail:list-styles',
  THUMBNAIL_GENERATE: 'thumbnail:generate',
  THUMBNAIL_SELECT: 'thumbnail:select',

  // YouTube Data API v3 & OAuth 2.0 Publishing
  YT_OAUTH_STATUS: 'yt-publish:oauth-status',
  YT_OAUTH_CONNECT: 'yt-publish:oauth-connect',
  YT_OAUTH_DISCONNECT: 'yt-publish:oauth-disconnect',
  YT_CHANNELS_LIST: 'yt-publish:channels-list',
  YT_PLAYLISTS_LIST: 'yt-publish:playlists-list',
  YT_CHANNEL_RECENT_THUMBS: 'yt-publish:channel-recent-thumbs',
  YT_UPLOAD_START: 'yt-publish:upload-start',
  YT_UPLOAD_RETRY: 'yt-publish:upload-retry',
  YT_UPLOAD_PROGRESS: 'yt-publish:upload-progress', // push main -> renderer
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  hardwareAcceleration: true,
  preferredEncoder: 'auto',
  preferLossless: true,
  defaultFormat: 'mp4',
  defaultQuality: 'original',
  defaultExportDirectory: '',
  tempDirectory: '',
  autoCleanTemp: true,
  maxTempStorageGb: 10,
  theme: 'dark',
  defaultPlaybackSpeed: 1,
  timelineThumbnailInterval: 5,
  localAi: {
    pythonExecutable: '',
    servicePort: 8765,
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    primaryReasoningModel: 'qwen3.5:35b-a3b',
    secondaryReasoningModel: 'qwen3:14b',
    useSecondaryModel: false,
    embeddingModel: 'nomic-embed-text:latest',
    asrModel: 'large-v3-turbo',
    asrComputeDevice: 'auto',
    audioClassificationModel: 'yamnet-local',
    speakerDiarizationModel: 'pyannote/speaker-diarization-3.1',
    preferGpu: true,
    maxConcurrency: 1,
  },
  audioAnalysis: {
    chunkDurationSeconds: 60,
    overlapSeconds: 5,
    contextPaddingBeforeSeconds: 10,
    contextPaddingAfterSeconds: 15,
    minClipDurationSeconds: 10,
    maxClipDurationSeconds: 90,
    detectionSensitivity: 0.55,
    highlightThreshold: 55,
    enabledCategories: [...HIGHLIGHT_CATEGORIES],
    languageHint: 'auto',
    enableVad: true,
    enableDiarization: true,
    enableAcoustics: true,
    enableAudioEvents: true,
    enableEmbeddings: false,
  },
  thumbnailGen: {
    comfyuiEndpoint: 'http://127.0.0.1:8188',
    localImageModel: '',
    referenceChannelId: '',
    candidateCount: 4,
    defaultSelectionCount: 1,
    width: 1280,
    height: 720,
    format: 'png',
  },
  exportQueue: {
    outputDirectory: '',
    videoFormat: 'mp4',
    videoQuality: 'original',
    namingConvention: '{title}_{start}-{end}',
    retentionDays: 30,
  },
  privacy: {
    localOnlyMode: true,
    allowYouTubeDataApi: true,
  },
  youtubeOAuth: {
    clientId: '',
    clientSecret: '',
  },
};

export const YOUTUBE_URL_REGEX = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com\/(watch\?.*v=|v\/|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{11})/;
