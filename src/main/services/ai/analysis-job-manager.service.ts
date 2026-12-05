import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import {
  AnalysisJobSummary,
  AnalysisProgressEvent,
  HighlightCandidate,
  SpeakerProfile,
  TranscriptSegment,
  AudioEventRecord,
} from '../../../shared/types';
import { DatabaseService } from '../storage/database.service';
import { SettingsService } from '../storage/settings.service';
import { YouTubeService } from '../youtube/youtube.service';
import { PythonServiceManager } from './python-service-manager.service';

export class AnalysisJobManager extends EventEmitter {
  constructor(
    private pythonMgr: PythonServiceManager,
    private dbService: DatabaseService,
    private settingsService: SettingsService,
    private youtubeService: YouTubeService
  ) {
    super();
  }

  async startAnalysis(input: {
    videoUrl: string;
    localMediaPath?: string;
    userPrompt?: string;
    languageHint?: 'auto' | 'en' | 'hi' | 'gu';
    title?: string;
    channel?: string;
    durationSeconds?: number;
  }): Promise<{ jobId: string; progress: AnalysisProgressEvent }> {
    const ok = await this.pythonMgr.ensureStarted();
    if (!ok) {
      const health = await this.pythonMgr.checkHealth();
      throw new Error(
        health.pythonError ||
          'Local Python AI service is unavailable. Install dependencies in python_service/requirements.txt and retry.'
      );
    }

    let videoId = this.youtubeService.extractVideoId(input.videoUrl) || `local_${Date.now()}`;
    let title = input.title || 'Untitled Livestream';
    let channel = input.channel || 'Unknown Channel';
    let duration = input.durationSeconds || 0;

    if (!input.localMediaPath && input.videoUrl.trim()) {
      const validation = this.youtubeService.validateUrl(input.videoUrl);
      if (!validation.valid) {
        throw new Error(validation.error || 'Invalid YouTube URL');
      }
      videoId = validation.videoId!;
      if (!input.title || duration <= 0) {
        try {
          const meta = await this.youtubeService.inspectVideo(input.videoUrl);
          title = meta.title;
          channel = meta.channel;
          duration = meta.duration;
          await this.dbService.upsertLivestream({
            id: `stream_${videoId}`,
            videoId,
            url: meta.webpageUrl || input.videoUrl,
            title,
            channel,
            durationSeconds: duration,
            thumbnailUrl: meta.thumbnail,
            createdAt: new Date().toISOString(),
          });
        } catch (err: any) {
          throw new Error(err.message || 'Failed to inspect YouTube livestream metadata');
        }
      }
    }

    const jobId = `analysis_${videoId}_${Date.now()}`;
    const settings = this.settingsService.getSettings();
    const ai = settings.localAi!;
    const audio = settings.audioAnalysis!;
    const privacy = settings.privacy!;

    const now = new Date().toISOString();
    await this.dbService.upsertAnalysisJob({
      jobId,
      videoId,
      videoUrl: input.videoUrl,
      title,
      channel,
      durationSeconds: duration,
      userPrompt: input.userPrompt,
      status: 'queued',
      currentStage: 'initializing',
      overallProgress: 0,
      currentOperation: 'Queued for local AI analysis',
      elapsedSeconds: 0,
      createdAt: now,
      updatedAt: now,
    });

    const res = await this.pythonMgr.requestJson<{
      job: any;
      progress: AnalysisProgressEvent;
    }>('POST', '/jobs', {
      job_id: jobId,
      video_id: videoId,
      video_url: input.videoUrl,
      title,
      channel,
      duration_seconds: duration,
      local_media_path: input.localMediaPath || null,
      user_prompt: input.userPrompt || null,
      config: {
        ollama_base_url: ai.ollamaBaseUrl,
        primary_model: ai.primaryReasoningModel,
        secondary_model: ai.secondaryReasoningModel,
        embedding_model: ai.embeddingModel,
        use_secondary_model: ai.useSecondaryModel,
        asr_model: ai.asrModel,
        asr_device: ai.asrComputeDevice,
        language_hint: input.languageHint || audio.languageHint || 'auto',
        enable_vad: audio.enableVad,
        enable_diarization: audio.enableDiarization,
        enable_acoustics: audio.enableAcoustics,
        enable_audio_events: audio.enableAudioEvents,
        enable_embeddings: audio.enableEmbeddings,
        chunk_duration_seconds: audio.chunkDurationSeconds,
        overlap_seconds: audio.overlapSeconds,
        context_padding_before_seconds: audio.contextPaddingBeforeSeconds,
        context_padding_after_seconds: audio.contextPaddingAfterSeconds,
        min_clip_duration_seconds: audio.minClipDurationSeconds,
        max_clip_duration_seconds: audio.maxClipDurationSeconds,
        detection_sensitivity: audio.detectionSensitivity,
        highlight_threshold: audio.highlightThreshold,
        enabled_categories: audio.enabledCategories,
        max_concurrency: ai.maxConcurrency,
        local_only_mode: privacy.localOnlyMode,
      },
    });

    this.attachProgressStream(jobId, videoId, input.videoUrl, title, channel, duration, input.userPrompt);
    return { jobId, progress: res.progress };
  }

  private attachProgressStream(
    jobId: string,
    videoId: string,
    videoUrl: string,
    title: string,
    channel: string,
    duration: number,
    userPrompt?: string
  ): void {
    this.pythonMgr.subscribeJobEvents(
      jobId,
      async (ev) => {
        this.emit('progress', ev);
        try {
          await this.dbService.upsertAnalysisJob({
            jobId,
            videoId,
            videoUrl,
            title,
            channel,
            durationSeconds: ev.totalDurationSeconds || duration,
            userPrompt,
            status: ev.status,
            currentStage: ev.stage,
            overallProgress: ev.overallProgress,
            currentOperation: ev.currentOperation,
            elapsedSeconds: ev.elapsedSeconds,
            error: ev.error || undefined,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });

          if (ev.status === 'completed') {
            await this.syncJobArtifactsToDb(jobId);
          }
        } catch (err) {
          console.warn('[AnalysisJobManager] Failed syncing progress to SQLite:', err);
        }
      },
      async () => {
        try {
          await this.syncJobArtifactsToDb(jobId);
        } catch {}
      }
    );
  }

  async syncJobArtifactsToDb(jobId: string): Promise<{
    candidates: HighlightCandidate[];
    speakers: SpeakerProfile[];
    audioEvents: AudioEventRecord[];
    transcripts: TranscriptSegment[];
  }> {
    const details = await this.pythonMgr.requestJson<any>('GET', `/jobs/${encodeURIComponent(jobId)}`);
    const candidates: HighlightCandidate[] = details.candidates || [];
    const speakers: SpeakerProfile[] = details.speakers || [];
    const audioEvents: AudioEventRecord[] = details.audio_events || [];

    let transcripts: TranscriptSegment[] = [];
    try {
      const tr = await this.pythonMgr.requestJson<any>('GET', `/jobs/${encodeURIComponent(jobId)}/transcript`);
      transcripts = tr.segments || [];
    } catch {}

    await this.dbService.saveHighlightCandidates(jobId, candidates);
    if (speakers.length > 0) await this.dbService.saveSpeakers(jobId, speakers);
    if (audioEvents.length > 0) await this.dbService.saveAudioEvents(jobId, audioEvents);
    if (transcripts.length > 0) await this.dbService.saveTranscriptSegments(jobId, transcripts);

    return { candidates, speakers, audioEvents, transcripts };
  }

  private getJobStorageDir(jobId: string): string {
    const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
    return path.join(userDataDir, 'ai_workspace', 'jobs', jobId);
  }

  private getDirectoryStats(dirPath: string): { bytes: number; fileCount: number } {
    if (!fs.existsSync(dirPath)) return { bytes: 0, fileCount: 0 };
    let bytes = 0;
    let fileCount = 0;
    const stack = [dirPath];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      try {
        const entries = fs.readdirSync(cur, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(cur, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (entry.isFile()) {
            try {
              bytes += fs.statSync(full).size;
              fileCount += 1;
            } catch {}
          }
        }
      } catch {}
    }
    return { bytes, fileCount };
  }

  async listJobs(): Promise<AnalysisJobSummary[]> {
    const jobs = await this.dbService.listAnalysisJobs();
    return jobs.map((j) => {
      const storagePath = this.getJobStorageDir(j.jobId);
      const { bytes, fileCount } = this.getDirectoryStats(storagePath);
      return {
        ...j,
        diskSizeBytes: bytes,
        fileCount,
        storagePath,
      };
    });
  }

  async getJobDetails(jobId: string): Promise<any> {
    try {
      const ok = await this.pythonMgr.ensureStarted();
      if (ok) {
        const details = await this.pythonMgr.requestJson('GET', `/jobs/${encodeURIComponent(jobId)}`);
        let transcript = [];
        try {
          const tr = await this.pythonMgr.requestJson<any>('GET', `/jobs/${encodeURIComponent(jobId)}/transcript`);
          transcript = tr.segments || [];
        } catch {}
        return { ...details, transcript };
      }
    } catch {}
    // Fallback to persisted SQLite data if Python service is offline
    const jobs = await this.dbService.listAnalysisJobs();
    const job = jobs.find((j) => j.jobId === jobId);
    const candidates = await this.dbService.getHighlightCandidates(jobId);
    const speakers = await this.dbService.getSpeakers(jobId);
    const audio_events = await this.dbService.getAudioEvents(jobId);
    const transcript = await this.dbService.getTranscriptSegments(jobId);
    return { job, candidates, speakers, audio_events, transcript };
  }

  async deleteJob(jobId: string): Promise<boolean> {
    try {
      const ok = await this.pythonMgr.ensureStarted();
      if (ok) {
        await this.pythonMgr.requestJson('DELETE', `/jobs/${encodeURIComponent(jobId)}`);
      }
    } catch {}
    await this.dbService.deleteAnalysisJob(jobId);
    const storagePath = this.getJobStorageDir(jobId);
    try {
      if (fs.existsSync(storagePath)) {
        fs.rmSync(storagePath, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn('[AnalysisJobManager] Failed removing job directory:', err);
    }
    return true;
  }

  async pauseJob(jobId: string): Promise<boolean> {
    const res = await this.pythonMgr.requestJson<{ paused: boolean }>(
      'POST',
      `/jobs/${encodeURIComponent(jobId)}/pause`
    );
    return res.paused;
  }

  async resumeJob(jobId: string): Promise<AnalysisProgressEvent> {
    await this.pythonMgr.ensureStarted();
    const res = await this.pythonMgr.requestJson<{ progress: AnalysisProgressEvent }>(
      'POST',
      `/jobs/${encodeURIComponent(jobId)}/resume`
    );
    const jobs = await this.dbService.listAnalysisJobs();
    const j = jobs.find((x) => x.jobId === jobId);
    this.attachProgressStream(
      jobId,
      j?.videoId || '',
      j?.videoUrl || '',
      j?.title || 'Livestream',
      j?.channel || '',
      j?.durationSeconds || 0,
      j?.userPrompt
    );
    return res.progress;
  }

  async cancelJob(jobId: string): Promise<boolean> {
    const res = await this.pythonMgr.requestJson<{ cancelled: boolean }>(
      'POST',
      `/jobs/${encodeURIComponent(jobId)}/cancel`
    );
    return res.cancelled;
  }

  async retryStage(jobId: string, stageId?: string): Promise<AnalysisProgressEvent> {
    await this.pythonMgr.ensureStarted();
    const res = await this.pythonMgr.requestJson<{ progress: AnalysisProgressEvent }>(
      'POST',
      `/jobs/${encodeURIComponent(jobId)}/retry-stage`,
      { stage_id: stageId || null }
    );
    const jobs = await this.dbService.listAnalysisJobs();
    const j = jobs.find((x) => x.jobId === jobId);
    this.attachProgressStream(
      jobId,
      j?.videoId || '',
      j?.videoUrl || '',
      j?.title || 'Livestream',
      j?.channel || '',
      j?.durationSeconds || 0,
      j?.userPrompt
    );
    return res.progress;
  }

  async renameSpeaker(jobId: string, speakerId: string, displayName: string): Promise<SpeakerProfile> {
    const res = await this.pythonMgr.requestJson<{ speaker: SpeakerProfile }>(
      'PATCH',
      `/jobs/${encodeURIComponent(jobId)}/speakers/${encodeURIComponent(speakerId)}`,
      { display_name: displayName }
    );
    await this.dbService.saveSpeakers(jobId, [res.speaker]);
    return res.speaker;
  }

  async semanticSearch(jobId: string, query: string, topK = 10): Promise<any[]> {
    await this.pythonMgr.ensureStarted();
    const settings = this.settingsService.getSettings();
    const res = await this.pythonMgr.requestJson<{ results: any[] }>('POST', '/search/semantic', {
      job_id: jobId,
      query,
      top_k: topK,
      ollama_base_url: settings.localAi?.ollamaBaseUrl || 'http://127.0.0.1:11434',
      embedding_model: settings.localAi?.embeddingModel || 'nomic-embed-text:latest',
    });
    return res.results || [];
  }
}
