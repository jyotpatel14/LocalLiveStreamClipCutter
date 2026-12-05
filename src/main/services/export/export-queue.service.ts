import { EventEmitter } from 'events';
import {
  ExportQueueItem,
  ExportRequest,
  ExportHistoryItem,
  ExportMode,
  ExportContainer,
} from '../../../shared/types';
import { ExportService } from './export.service';
import { DatabaseService } from '../storage/database.service';
import { SettingsService } from '../storage/settings.service';

export class ExportQueueService extends EventEmitter {
  private isProcessing = false;
  private isPaused = false;
  private activeQueueItemId: string | null = null;

  constructor(
    private exportService: ExportService,
    private dbService: DatabaseService,
    private settingsService: SettingsService
  ) {
    super();
  }

  async listItems(): Promise<ExportQueueItem[]> {
    return this.dbService.getQueueItems();
  }

  async addItem(input: {
    jobId?: string;
    candidateId?: string;
    sourceVideoId: string;
    sourceVideoUrl: string;
    sourceTitle: string;
    title: string;
    startTime: number;
    endTime: number;
    category: string;
    transcriptExcerpt: string;
    aiExplanation: string;
    highlightScore: number;
    mode?: ExportMode;
    container?: ExportContainer;
    selectedResolution?: string;
    outputDirectory?: string;
  }): Promise<ExportQueueItem> {
    if (input.endTime <= input.startTime) {
      throw new Error('Invalid clip boundaries: End time must be greater than start time.');
    }

    const existing = await this.dbService.getQueueItems();
    const settings = this.settingsService.getSettings();
    const now = new Date().toISOString();

    const item: ExportQueueItem = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sortOrder: existing.length,
      jobId: input.jobId,
      candidateId: input.candidateId,
      sourceVideoId: input.sourceVideoId,
      sourceVideoUrl: input.sourceVideoUrl,
      sourceTitle: input.sourceTitle,
      title: input.title,
      startTime: input.startTime,
      endTime: input.endTime,
      duration: Math.max(0.1, input.endTime - input.startTime),
      category: input.category || 'Other',
      transcriptExcerpt: input.transcriptExcerpt || '',
      aiExplanation: input.aiExplanation || '',
      highlightScore: input.highlightScore || 0,
      mode: input.mode || (settings.preferLossless ? 'lossless' : 'frame_accurate'),
      container: input.container || settings.defaultFormat || 'mp4',
      selectedResolution: input.selectedResolution,
      outputDirectory:
        input.outputDirectory ||
        settings.exportQueue?.outputDirectory ||
        settings.defaultExportDirectory ||
        process.cwd(),
      status: 'Queued',
      thumbnails: [],
      uploadStatus: 'idle',
      uploadProgressPercent: 0,
      createdAt: now,
      updatedAt: now,
    };

    await this.dbService.upsertQueueItem(item);
    await this.notifyUpdated();
    return item;
  }

  async updateItem(id: string, patch: Partial<ExportQueueItem>): Promise<ExportQueueItem> {
    const items = await this.dbService.getQueueItems();
    const found = items.find((i) => i.id === id);
    if (!found) {
      throw new Error(`Queue item not found: ${id}`);
    }

    const updated: ExportQueueItem = {
      ...found,
      ...patch,
      duration:
        patch.startTime !== undefined || patch.endTime !== undefined
          ? Math.max(0.1, (patch.endTime ?? found.endTime) - (patch.startTime ?? found.startTime))
          : found.duration,
      updatedAt: new Date().toISOString(),
    };
    await this.dbService.upsertQueueItem(updated);
    await this.notifyUpdated();
    return updated;
  }

  async removeItem(id: string): Promise<void> {
    if (this.activeQueueItemId === id) {
      this.exportService.cancelExport(id);
      this.activeQueueItemId = null;
    }
    await this.dbService.removeQueueItem(id);
    await this.notifyUpdated();
  }

  async reorder(orderedIds: string[]): Promise<ExportQueueItem[]> {
    await this.dbService.reorderQueueItems(orderedIds);
    return await this.notifyUpdated();
  }

  pauseQueue(): boolean {
    this.isPaused = true;
    return true;
  }

  async resumeQueue(): Promise<void> {
    this.isPaused = false;
    await this.exportAll();
  }

  async exportOne(id: string): Promise<ExportQueueItem> {
    const items = await this.dbService.getQueueItems();
    const item = items.find((i) => i.id === id);
    if (!item) {
      throw new Error(`Queue item not found: ${id}`);
    }
    if (item.status === 'Processing') {
      return item;
    }

    await this.updateItem(id, { status: 'Processing', error: undefined });
    this.activeQueueItemId = id;

    const request: ExportRequest = {
      videoUrl: item.sourceVideoUrl,
      videoId: item.sourceVideoId,
      title: item.title,
      startTime: item.startTime,
      endTime: item.endTime,
      mode: item.mode,
      container: item.container,
      targetResolution: item.selectedResolution,
      outputDirectory: item.outputDirectory,
      preserveAudioQuality: true,
    };

    try {
      // Delegate clipping strictly to the protected existing ExportService
      const result = await this.exportService.startExport(id, request);
      const updated = await this.updateItem(id, {
        status: 'Ready',
        exportedFilePath: result.outputPath,
        exportedFileSize: result.fileSize,
        encoderUsed: result.encoderUsed,
        duration: result.duration,
        error: undefined,
      });

      const now = new Date().toISOString();
      await this.dbService.saveExportedClipRecord({
        id: `clip_${id}`,
        queueItemId: id,
        filePath: result.outputPath,
        fileSize: result.fileSize,
        duration: result.duration,
        resolution: result.resolution,
        fps: result.fps,
        encoderUsed: result.encoderUsed,
        createdAt: now,
      });

      // Also record in export_history so existing HistoryView reflects exported queue clips
      const hist: ExportHistoryItem = {
        id,
        videoId: item.sourceVideoId,
        title: item.title,
        videoUrl: item.sourceVideoUrl,
        startTime: item.startTime,
        endTime: item.endTime,
        duration: result.duration,
        resolution: result.resolution,
        fps: result.fps,
        container: item.container,
        mode: item.mode,
        encoderUsed: result.encoderUsed,
        filePath: result.outputPath,
        fileSize: result.fileSize,
        createdAt: now,
        status: 'completed',
      };
      await this.dbService.addHistory(hist);
      this.activeQueueItemId = null;
      return updated;
    } catch (err: any) {
      this.activeQueueItemId = null;
      const isCancelled = (err?.message || '').toLowerCase().includes('cancel');
      return await this.updateItem(id, {
        status: isCancelled ? 'Cancelled' : 'Failed',
        error: err?.message || 'Export failed',
      });
    }
  }

  async exportAll(): Promise<ExportQueueItem[]> {
    if (this.isProcessing) {
      return this.listItems();
    }
    this.isProcessing = true;
    this.isPaused = false;

    try {
      while (!this.isPaused) {
        const items = await this.dbService.getQueueItems();
        const nextItem = items.find((i) => i.status === 'Queued');
        if (!nextItem) break;
        await this.exportOne(nextItem.id);
      }
    } finally {
      this.isProcessing = false;
    }
    return this.listItems();
  }

  async retryItem(id: string): Promise<ExportQueueItem> {
    await this.updateItem(id, { status: 'Queued', error: undefined });
    return this.exportOne(id);
  }

  private async notifyUpdated(): Promise<ExportQueueItem[]> {
    const items = await this.dbService.getQueueItems();
    this.emit('updated', items);
    return items;
  }
}
