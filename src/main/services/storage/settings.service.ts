import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import { AppSettings } from '../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../shared/constants';

export class SettingsService {
  private settingsPath: string;
  private settings: AppSettings;

  constructor(customPath?: string) {
    const defaultExportDir = app ? app.getPath('videos') : path.join(process.cwd(), 'exports');
    const defaultTempDir = app ? path.join(app.getPath('temp'), 'yt-cutter') : path.join(process.cwd(), '.temp');

    this.settings = {
      ...DEFAULT_SETTINGS,
      defaultExportDirectory: defaultExportDir,
      tempDirectory: defaultTempDir,
      exportQueue: {
        ...DEFAULT_SETTINGS.exportQueue!,
        outputDirectory: defaultExportDir,
      },
    };

    if (customPath) {
      this.settingsPath = customPath;
    } else {
      const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      this.settingsPath = path.join(userDataDir, 'settings.json');
    }

    this.load();
  }

  private mergeSettings(base: AppSettings, incoming: Partial<AppSettings>): AppSettings {
    return {
      ...base,
      ...incoming,
      localAi: { ...DEFAULT_SETTINGS.localAi!, ...(base.localAi || {}), ...(incoming.localAi || {}) },
      audioAnalysis: {
        ...DEFAULT_SETTINGS.audioAnalysis!,
        ...(base.audioAnalysis || {}),
        ...(incoming.audioAnalysis || {}),
      },
      thumbnailGen: {
        ...DEFAULT_SETTINGS.thumbnailGen!,
        ...(base.thumbnailGen || {}),
        ...(incoming.thumbnailGen || {}),
      },
      exportQueue: {
        ...DEFAULT_SETTINGS.exportQueue!,
        ...(base.exportQueue || {}),
        ...(incoming.exportQueue || {}),
      },
      privacy: {
        ...DEFAULT_SETTINGS.privacy!,
        ...(base.privacy || {}),
        ...(incoming.privacy || {}),
      },
      youtubeOAuth: {
        ...DEFAULT_SETTINGS.youtubeOAuth!,
        ...(base.youtubeOAuth || {}),
        ...(incoming.youtubeOAuth || {}),
      },
    };
  }

  private load(): void {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const raw = fs.readFileSync(this.settingsPath, 'utf-8');
        const parsed = JSON.parse(raw);
        this.settings = this.mergeSettings(this.settings, parsed);
      }
    } catch (err) {
      console.warn('Failed to read settings from disk, using defaults:', err);
    }
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.settings = this.mergeSettings(this.settings, partial);
    try {
      fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to save settings:', err);
    }
    return this.getSettings();
  }
}
