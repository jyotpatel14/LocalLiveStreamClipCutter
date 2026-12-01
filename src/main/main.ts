import { app, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import { YouTubeService } from './services/youtube/youtube.service';
import { GpuDetectionService } from './services/hardware/gpu-detection.service';
import { FFprobeService } from './services/video/ffprobe.service';
import { ThumbnailService } from './services/video/thumbnail.service';
import { DatabaseService } from './services/storage/database.service';
import { SettingsService } from './services/storage/settings.service';
import { ExportService } from './services/export/export.service';
import { registerIpcHandlers } from './ipc/ipc-handler';

let mainWindow: BrowserWindow | null = null;

async function createWindow() {
  const iconCandidates = [
    path.join(process.cwd(), 'build/icon.png'),
    path.join(__dirname, '../../build/icon.png'),
    path.join(process.resourcesPath || '', 'build/icon.png'),
  ];
  const windowIcon = iconCandidates.find((p) => fs.existsSync(p));

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#07090e',
    title: `YouTube Clips Cutter v${app.getVersion() || '1.0.0'}`,
    autoHideMenuBar: true,
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
    show: false,
  });

  // Smooth window show
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Services initialization
  const youtubeService = new YouTubeService();
  const gpuService = new GpuDetectionService();
  const ffprobeService = new FFprobeService();
  const thumbnailService = new ThumbnailService();
  const dbService = new DatabaseService();
  const settingsService = new SettingsService();
  const exportService = new ExportService(youtubeService, gpuService, ffprobeService);

  // Initialize SQLite
  await dbService.init();

  // Register all IPC endpoints
  registerIpcHandlers(
    mainWindow,
    youtubeService,
    gpuService,
    ffprobeService,
    thumbnailService,
    dbService,
    settingsService,
    exportService
  );

  // Load URL
  if (process.env.VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    // In production or default build
    const indexPath = path.join(__dirname, '../../dist-renderer/index.html');
    mainWindow.loadFile(indexPath).catch(() => {
      // If dev server runs on standard port 5173
      mainWindow?.loadURL('http://localhost:5173');
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
