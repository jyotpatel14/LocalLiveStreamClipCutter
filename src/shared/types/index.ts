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
};

export type TimelineThumbnail = {
  time: number;
  dataUrl: string;
};
