import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { DatabaseService } from '../src/main/services/storage/database.service';
import { SettingsService } from '../src/main/services/storage/settings.service';
import { ExportQueueService } from '../src/main/services/export/export-queue.service';
import { YouTubePublishService } from '../src/main/services/youtube/youtube-publish.service';
import { ExportService } from '../src/main/services/export/export.service';
import { ExportResult } from '../src/shared/types';

describe('Enhanced Persistence, Export Queue & YouTube Publish Services', () => {
  const tempDir = path.join(os.tmpdir(), `yt-cutter-enh-tests-${Date.now()}`);
  const dbPath = path.join(tempDir, 'enhanced.sqlite');
  const settingsPath = path.join(tempDir, 'settings.json');
  const tokenPath = path.join(tempDir, 'tokens.json');

  beforeAll(() => {
    fs.mkdirSync(tempDir, { recursive: true });
  });

  afterAll(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {}
  });

  it('migrates legacy settings.json cleanly while preserving all existing preferences', () => {
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        hardwareAcceleration: false,
        preferLossless: false,
        defaultFormat: 'mkv',
        defaultExportDirectory: tempDir,
      })
    );

    const svc = new SettingsService(settingsPath);
    const loaded = svc.getSettings();
    expect(loaded.hardwareAcceleration).toBe(false);
    expect(loaded.preferLossless).toBe(false);
    expect(loaded.defaultFormat).toBe('mkv');
    expect(loaded.defaultExportDirectory).toBe(tempDir);
    expect(loaded.localAi?.primaryReasoningModel).toBe('qwen3.5:35b-a3b');
    expect(loaded.localAi?.secondaryReasoningModel).toBe('qwen3:14b');
    expect(loaded.privacy?.localOnlyMode).toBe(true);
  });

  it('persists analysis jobs, candidates, speakers, metadata, thumbnails, and style profiles in SQLite', async () => {
    const db = new DatabaseService(dbPath);
    await db.init();

    await db.upsertAnalysisJob({
      jobId: 'job_test_1',
      videoId: 'jNQXAC9IVRw',
      videoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      title: 'Test 7h Livestream',
      channel: 'Test Channel',
      durationSeconds: 25200,
      userPrompt: 'jumpscares',
      status: 'completed',
      currentStage: 'finalizing',
      overallProgress: 100,
      currentOperation: 'Done',
      elapsedSeconds: 120,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const jobs = await db.listAnalysisJobs();
    expect(jobs.length).toBe(1);
    expect(jobs[0].jobId).toBe('job_test_1');

    await db.saveHighlightCandidates('job_test_1', [
      {
        id: 'cand_1',
        job_id: 'job_test_1',
        title: 'Unexpected jumpscare',
        start: 5075,
        end: 5118,
        duration: 43,
        score: 94,
        category: 'Jumpscare',
        languages: ['en', 'hi'],
        speakers: ['Me'],
        transcript_excerpt: 'Wait what was that?!',
        what_happened: 'Sudden jumpscare',
        why_detected: 'Acoustic spike + reaction',
        what_speakers_said: 'Bro that scared me',
        audio_events_summary: 'sudden_loud_sound, screaming',
        why_interesting: 'Strong genuine surprise',
        confidence: 0.92,
        prompt_relevance: 0.95,
        source_window_ids: ['win_001'],
      },
    ]);

    const cands = await db.getHighlightCandidates('job_test_1');
    expect(cands.length).toBe(1);
    expect(cands[0].score).toBe(94);
    expect(cands[0].languages).toEqual(['en', 'hi']);

    await db.saveThumbnailStyleProfile({
      id: 'style_1',
      channelId: 'UC123',
      channelTitle: 'My Channel',
      sampleCount: 5,
      dominantColors: ['#FF2D55', '#0C0F17'],
      avgBrightness: 0.42,
      avgContrast: 0.68,
      avgSaturation: 0.61,
      textPlacement: 'upper-left',
      composition: 'high contrast',
      brandingNotes: 'Test notes',
      createdAt: new Date().toISOString(),
    });
    const profiles = await db.listThumbnailStyleProfiles();
    expect(profiles.length).toBe(1);
    expect(profiles[0].dominantColors).toContain('#FF2D55');
  });

  it('delegates ExportQueueService exports to existing ExportService and persists state transitions & retry', async () => {
    const db = new DatabaseService(dbPath);
    await db.init();
    const settingsSvc = new SettingsService(settingsPath);
    const outFile = path.join(tempDir, 'exported_clip.mp4');
    fs.writeFileSync(outFile, 'synthetic-mp4-bytes');

    let shouldFail = true;
    const mockExportService = {
      startExport: vi.fn(async (jobId: string): Promise<ExportResult> => {
        if (shouldFail) {
          throw new Error('Transient stream error');
        }
        return {
          jobId,
          success: true,
          outputPath: outFile,
          fileSize: 2048,
          duration: 30,
          resolution: '1920x1080',
          fps: 60,
          encoderUsed: 'Stream Copy (Lossless)',
          processingTimeMs: 250,
        };
      }),
      cancelExport: vi.fn(() => true),
    } as unknown as ExportService;

    const queueSvc = new ExportQueueService(mockExportService, db, settingsSvc);

    const item1 = await queueSvc.addItem({
      sourceVideoId: 'jNQXAC9IVRw',
      sourceVideoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      sourceTitle: 'Livestream',
      title: 'Clip 1',
      startTime: 100,
      endTime: 130,
      category: 'Funny moment',
      transcriptExcerpt: 'Haha',
      aiExplanation: 'Funny exchange',
      highlightScore: 88,
      outputDirectory: tempDir,
    });
    const item2 = await queueSvc.addItem({
      sourceVideoId: 'jNQXAC9IVRw',
      sourceVideoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      sourceTitle: 'Livestream',
      title: 'Clip 2',
      startTime: 200,
      endTime: 225,
      category: 'Jumpscare',
      transcriptExcerpt: 'Whoa',
      aiExplanation: 'Scary moment',
      highlightScore: 91,
      outputDirectory: tempDir,
    });

    // Reorder item2 ahead of item1
    const reordered = await queueSvc.reorder([item2.id, item1.id]);
    expect(reordered[0].id).toBe(item2.id);

    // Adjust timestamps
    const adjusted = await queueSvc.updateItem(item2.id, { startTime: 195, endTime: 230 });
    expect(adjusted.duration).toBe(35);

    // Trigger failure then retry
    const failed = await queueSvc.exportOne(item2.id);
    expect(failed.status).toBe('Failed');
    expect(failed.error).toContain('Transient stream error');

    shouldFail = false;
    const retried = await queueSvc.retryItem(item2.id);
    expect(retried.status).toBe('Ready');
    expect(retried.exportedFilePath).toBe(outFile);
    expect(mockExportService.startExport).toHaveBeenCalledTimes(2);

    // Cleanup
    await queueSvc.removeItem(item1.id);
    await queueSvc.removeItem(item2.id);
  });

  it('keeps YouTubePublishService disconnected by default and requires explicit user OAuth', async () => {
    const db = new DatabaseService(dbPath);
    await db.init();
    const settingsSvc = new SettingsService(settingsPath);
    const mockExportService = {} as ExportService;
    const queueSvc = new ExportQueueService(mockExportService, db, settingsSvc);
    const ytPub = new YouTubePublishService(settingsSvc, db, queueSvc, tokenPath);

    const status = await ytPub.getStatus();
    expect(status.connected).toBe(false);
    await expect(
      ytPub.publishClip({
        queueItemId: 'missing',
        channelId: 'UC1',
        title: 'Test',
        description: 'Desc',
        tags: [],
        categoryId: '20',
        privacyStatus: 'private',
        madeForKids: false,
        containsSyntheticMedia: false,
        allowEmbedding: true,
        notifySubscribers: false,
        license: 'youtube',
      })
    ).rejects.toThrow(/exported before publishing/i);
  });
});
