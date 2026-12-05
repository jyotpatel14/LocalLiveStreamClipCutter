export type VideoFormat = {
  formatId: string;
  ext: string;
  resolution: string;
  width: number;
  height: number;
  fps: number;
  vcodec: string;
  acodec: string;
  filesizeApprox?: number;
  tbr?: number; // total bitrate in kbps
  vbr?: number;
  abr?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  protocol?: string;
  url?: string;
};

export type VideoMetadata = {
  id: string;
  url: string;
  title: string;
  channel: string;
  channelUrl?: string;
  thumbnail: string;
  duration: number; // in seconds
  isLive: boolean;
  isCompletedLive: boolean;
  hasDvr: boolean;
  dvrWindowSeconds?: number;
  resolutions: string[];
  frameRates: number[];
  videoCodecs: string[];
  audioCodecs: string[];
  formats: VideoFormat[];
  previewUrl?: string; // direct playable URL for HTML5 video element or local temp stream
  audioUrl?: string;
  webpageUrl: string;
};

export type HardwareEncoder = {
  id: string;
  name: string;
  type: 'nvidia_nvenc' | 'intel_qsv' | 'amd_amf' | 'apple_videotoolbox' | 'cpu';
  codec: 'h264' | 'hevc' | 'av1' | 'vp9';
  available: boolean;
  priority: number;
};

export type HardwareInfo = {
  hasGpu: boolean;
  gpuName: string;
  gpuMemoryMb?: number;
  gpuDriverVersion?: string;
  primaryEncoderType: 'nvidia_nvenc' | 'intel_qsv' | 'amd_amf' | 'apple_videotoolbox' | 'cpu';
  availableEncoders: HardwareEncoder[];
  supportsH264Nvenc: boolean;
  supportsHevcNvenc: boolean;
  supportsAv1Nvenc: boolean;
  supportsQsv: boolean;
  supportsAmf: boolean;
  utilizationPercent?: number;
};

export type ExportMode = 'lossless' | 'frame_accurate';
export type ExportContainer = 'mp4' | 'mkv' | 'webm';

export type ExportRequest = {
  videoUrl: string;
  videoId: string;
  title: string;
  startTime: number; // seconds
  endTime: number; // seconds
  mode: ExportMode;
  container: ExportContainer;
  selectedFormatId?: string;
  targetResolution?: string;
  targetFps?: number;
  encoderId?: string;
  outputDirectory: string;
  customFilename?: string;
  preserveAudioQuality: boolean;
  crfOrCq?: number;
  preset?: string;
};

export type ExportStage =
  | 'idle'
  | 'inspecting'
  | 'extracting_source'
  | 'processing'
  | 'muxing'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ExportProgress = {
  jobId: string;
  stage: ExportStage;
  stageMessage: string;
  percent: number;
  processedSeconds: number;
  totalDurationSeconds: number;
  currentFps?: number;
  speed?: string;
  etaSeconds?: number;
  estimatedRemainingTime?: string;
  activeProcessingMethod: string;
  outputPath?: string;
  outputSize?: number;
  error?: string;
};

export type ExportResult = {
  jobId: string;
  success: boolean;
  outputPath: string;
  fileSize: number;
  duration: number;
  resolution: string;
  fps: number;
  encoderUsed: string;
  processingTimeMs: number;
  error?: string;
};

export type ExportHistoryItem = {
  id: string;
  videoId: string;
  title: string;
  videoUrl: string;
  startTime: number;
  endTime: number;
  duration: number;
  resolution: string;
  fps: number;
  container: string;
  mode: ExportMode;
  encoderUsed: string;
  filePath: string;
  fileSize: number;
  createdAt: string;
  status: 'completed' | 'failed' | 'cancelled';
  thumbnailUrl?: string;
};

export type LocalAiSettings = {
  pythonExecutable: string;
  servicePort: number;
  ollamaBaseUrl: string;
  primaryReasoningModel: string;
  secondaryReasoningModel: string;
  useSecondaryModel: boolean;
  embeddingModel: string;
  asrModel: 'large-v3-turbo' | 'large-v3' | 'medium' | string;
  asrComputeDevice: 'auto' | 'cuda' | 'cpu';
  audioClassificationModel: string;
  speakerDiarizationModel: string;
  preferGpu: boolean;
  maxConcurrency: number;
};

export type AudioAnalysisSettings = {
  chunkDurationSeconds: number;
  overlapSeconds: number;
  contextPaddingBeforeSeconds: number;
  contextPaddingAfterSeconds: number;
  minClipDurationSeconds: number;
  maxClipDurationSeconds: number;
  detectionSensitivity: number;
  highlightThreshold: number;
  enabledCategories: string[];
  languageHint?: 'auto' | 'en' | 'hi' | 'gu';
  enableVad: boolean;
  enableDiarization: boolean;
  enableAcoustics: boolean;
  enableAudioEvents: boolean;
  enableEmbeddings: boolean;
};

export type ThumbnailGenSettings = {
  comfyuiEndpoint: string;
  localImageModel: string;
  referenceChannelId: string;
  candidateCount: number;
  defaultSelectionCount: number;
  width: number;
  height: number;
  format: 'png' | 'jpg';
  activeStyleProfileId?: string;
};

export type ExportQueueSettings = {
  outputDirectory: string;
  videoFormat: ExportContainer;
  videoQuality: 'original' | 'highest' | '1080p' | '720p';
  namingConvention: string;
  retentionDays: number;
};

export type PrivacySettings = {
  localOnlyMode: boolean;
  allowYouTubeDataApi: boolean;
};

export type YouTubeOAuthConfig = {
  clientId: string;
  clientSecret: string;
};

export type AppSettings = {
  hardwareAcceleration: boolean;
  preferredEncoder: 'auto' | 'nvidia_nvenc' | 'intel_qsv' | 'amd_amf' | 'cpu';
  preferLossless: boolean;
  defaultFormat: ExportContainer;
  defaultQuality: 'original' | 'highest' | '1080p' | '720p';
  defaultExportDirectory: string;
  tempDirectory: string;
  autoCleanTemp: boolean;
  maxTempStorageGb: number;
  theme: 'dark';
  defaultPlaybackSpeed: number;
  timelineThumbnailInterval: number; // in seconds
  // Additive Local AI & Publishing configuration (optional for backward compatibility)
  localAi?: LocalAiSettings;
  audioAnalysis?: AudioAnalysisSettings;
  thumbnailGen?: ThumbnailGenSettings;
  exportQueue?: ExportQueueSettings;
  privacy?: PrivacySettings;
  youtubeOAuth?: YouTubeOAuthConfig;
};

export type TimelineThumbnail = {
  time: number;
  dataUrl: string;
};

// =====================================================================
// Local AI Discovery, Progress, Queue & Publishing Types
// =====================================================================

export type AnalysisStageStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'failed';
export type AnalysisJobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export type StageProgressInfo = {
  id: string;
  label: string;
  status: AnalysisStageStatus;
  completed_chunks: number;
  total_chunks: number;
  failed_chunks: number;
  last_completed_range?: string | null;
  current_range?: string | null;
  current_operation: string;
  started_at?: string | null;
  completed_at?: string | null;
  error?: string | null;
};

export type AnalysisProgressEvent = {
  jobId: string;
  stage: string;
  stageLabel: string;
  status: AnalysisJobStatus;
  overallProgress: number;
  completedChunks: number;
  totalChunks: number;
  failedChunks: number;
  processedDurationSeconds: number;
  totalDurationSeconds: number;
  currentOperation: string;
  processingSpeed?: string | null;
  elapsedSeconds: number;
  estimatedRemainingSeconds?: number | null;
  lastCompletedChunk?: string | null;
  currentChunk?: string | null;
  stages: StageProgressInfo[];
  candidateCount: number;
  error?: string | null;
};

export type SpeakerProfile = {
  id: string;
  job_id: string;
  speaker_label: string;
  display_name: string;
  total_duration_seconds: number;
  segment_count: number;
  sample_audio_path?: string | null;
  sample_start?: number | null;
  sample_end?: number | null;
};

export type TranscriptSegment = {
  id: string;
  job_id: string;
  chunk_index: number;
  start: number;
  end: number;
  text: string;
  language: string;
  speakerId: string;
  confidence: number;
};

export type AudioEventRecord = {
  id: string;
  job_id: string;
  chunk_index: number;
  start: number;
  end: number;
  event_type: string;
  raw_label: string;
  confidence: number;
  track_name: string;
};

export type HighlightCandidate = {
  id: string;
  job_id: string;
  title: string;
  start: number;
  end: number;
  duration: number;
  score: number;
  category: string;
  languages: string[];
  speakers: string[];
  transcript_excerpt: string;
  what_happened: string;
  why_detected: string;
  what_speakers_said: string;
  audio_events_summary: string;
  why_interesting: string;
  confidence: number;
  prompt_relevance: number;
  source_window_ids: string[];
};

export type AnalysisJobSummary = {
  jobId: string;
  videoId: string;
  videoUrl: string;
  title: string;
  channel: string;
  durationSeconds: number;
  userPrompt?: string;
  status: AnalysisJobStatus;
  currentStage: string;
  overallProgress: number;
  currentOperation: string;
  elapsedSeconds: number;
  error?: string;
  diskSizeBytes?: number;
  fileCount?: number;
  storagePath?: string;
  createdAt: string;
  updatedAt: string;
};

export type ExportQueueStatus =
  | 'Queued'
  | 'Processing'
  | 'Ready'
  | 'Failed'
  | 'Uploaded'
  | 'Cancelled';

export type ClipMetadataRecord = {
  clipId: string;
  titleSuggestions: string[];
  selectedTitle: string;
  description: string;
  tags: string[];
  hashtags: string[];
  suggestedCategory: string;
  modelUsed: string;
  updatedAt: string;
};

export type ThumbnailCandidateRecord = {
  id: string;
  clipId: string;
  filePath: string;
  sourceFramePath?: string;
  width: number;
  height: number;
  format: string;
  selected: boolean;
  modelUsed?: string;
  dataUrl?: string;
};

export type ThumbnailStyleProfileRecord = {
  id: string;
  channelId: string;
  channelTitle: string;
  sampleCount: number;
  dominantColors: string[];
  avgBrightness: number;
  avgContrast: number;
  avgSaturation: number;
  textPlacement: string;
  composition: string;
  brandingNotes: string;
  createdAt: string;
};

export type ExportQueueItem = {
  id: string;
  sortOrder: number;
  jobId?: string;
  candidateId?: string;
  sourceVideoId: string;
  sourceVideoUrl: string;
  sourceTitle: string;
  title: string;
  startTime: number;
  endTime: number;
  duration: number;
  category: string;
  transcriptExcerpt: string;
  aiExplanation: string;
  highlightScore: number;
  mode: ExportMode;
  container: ExportContainer;
  selectedResolution?: string;
  outputDirectory: string;
  status: ExportQueueStatus;
  exportedFilePath?: string;
  exportedFileSize?: number;
  encoderUsed?: string;
  error?: string;
  metadata?: ClipMetadataRecord;
  thumbnails: ThumbnailCandidateRecord[];
  youtubeVideoId?: string;
  youtubeUrl?: string;
  uploadStatus?: 'idle' | 'uploading' | 'completed' | 'failed';
  uploadProgressPercent?: number;
  createdAt: string;
  updatedAt: string;
};

export type YouTubeChannelInfo = {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
};

export type YouTubePlaylistInfo = {
  id: string;
  title: string;
  itemCount?: number;
};

export type YouTubePublishRequest = {
  queueItemId: string;
  channelId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacyStatus: 'public' | 'private' | 'unlisted';
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  playlistId?: string;
  allowEmbedding: boolean;
  notifySubscribers: boolean;
  license: 'youtube' | 'creativeCommon';
  thumbnailPath?: string;
};

export type YouTubeUploadRecord = {
  id: string;
  queueItemId: string;
  channelId: string;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  status: 'pending' | 'uploading' | 'completed' | 'failed';
  bytesUploaded: number;
  totalBytes: number;
  percent: number;
  resumableSessionUri?: string;
  error?: string;
  updatedAt: string;
};

export type AiServiceHealth = {
  pythonServiceRunning: boolean;
  pythonPort?: number;
  pythonError?: string;
  capabilities?: Record<string, boolean>;
  ollama?: {
    available: boolean;
    base_url: string;
    models: string[];
    error?: string | null;
  };
  comfyui?: {
    available: boolean;
    url: string;
    models: string[];
    error?: string | null;
  };
};
