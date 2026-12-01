import { AppSettings } from '../types';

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
};

export const YOUTUBE_URL_REGEX = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com\/(watch\?.*v=|v\/|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{11})/;
