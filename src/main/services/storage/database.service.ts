import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import {
  ExportHistoryItem,
  ExportQueueItem,
  ClipMetadataRecord,
  ThumbnailCandidateRecord,
  ThumbnailStyleProfileRecord,
  YouTubeChannelInfo,
  YouTubeUploadRecord,
  AnalysisJobSummary,
  HighlightCandidate,
  SpeakerProfile,
  TranscriptSegment,
  AudioEventRecord,
} from '../../../shared/types';

export class DatabaseService {
  private db: Database | null = null;
  private dbPath: string;
  private SQL: SqlJsStatic | null = null;

  constructor(customPath?: string) {
    if (customPath) {
      this.dbPath = customPath;
    } else {
      const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      this.dbPath = path.join(userDataDir, 'youtube_cutter.sqlite');
    }
  }

  async init(): Promise<void> {
    if (this.db) return;

    this.SQL = await initSqlJs({
      locateFile: (file: string) => {
        const candidates = [
          path.join(__dirname, file),
          path.join(process.cwd(), 'node_modules/sql.js/dist', file),
          path.join(process.resourcesPath || '', 'app.asar.unpacked/node_modules/sql.js/dist', file),
          path.join(process.resourcesPath || '', 'app.asar/node_modules/sql.js/dist', file),
        ];
        for (const candidate of candidates) {
          if (fs.existsSync(candidate)) {
            return candidate;
          }
        }
        return file;
      },
    });

    if (fs.existsSync(this.dbPath)) {
      try {
        const fileBuffer = fs.readFileSync(this.dbPath);
        this.db = new this.SQL.Database(fileBuffer);
      } catch (e) {
        console.warn('Failed to load existing SQLite database, creating new one:', e);
        this.db = new this.SQL.Database();
      }
    } else {
      this.db = new this.SQL.Database();
    }

    this.createTables();
    this.save();
  }

  private createTables(): void {
    if (!this.db) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS export_history (
        id TEXT PRIMARY KEY,
        videoId TEXT NOT NULL,
        title TEXT NOT NULL,
        videoUrl TEXT NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        duration REAL NOT NULL,
        resolution TEXT NOT NULL,
        fps REAL NOT NULL,
        container TEXT NOT NULL,
        mode TEXT NOT NULL,
        encoderUsed TEXT NOT NULL,
        filePath TEXT NOT NULL,
        fileSize INTEGER NOT NULL,
        createdAt TEXT NOT NULL,
        status TEXT NOT NULL,
        thumbnailUrl TEXT
      );

      -- Phase 15 Additive Tables (100% Backward Compatible)
      CREATE TABLE IF NOT EXISTS livestreams (
        id TEXT PRIMARY KEY,
        videoId TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        channel TEXT NOT NULL,
        durationSeconds REAL NOT NULL DEFAULT 0,
        thumbnailUrl TEXT,
        localMediaPath TEXT,
        createdAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS analysis_jobs (
        jobId TEXT PRIMARY KEY,
        livestreamId TEXT,
        videoId TEXT NOT NULL,
        videoUrl TEXT NOT NULL,
        title TEXT NOT NULL,
        channel TEXT NOT NULL,
        durationSeconds REAL NOT NULL DEFAULT 0,
        userPrompt TEXT,
        status TEXT NOT NULL,
        currentStage TEXT NOT NULL,
        overallProgress INTEGER NOT NULL DEFAULT 0,
        currentOperation TEXT NOT NULL DEFAULT '',
        elapsedSeconds REAL NOT NULL DEFAULT 0,
        error TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_analysis_jobs_updated ON analysis_jobs(updatedAt DESC);

      CREATE TABLE IF NOT EXISTS audio_chunks (
        jobId TEXT NOT NULL,
        chunkIndex INTEGER NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        filePath TEXT NOT NULL,
        status TEXT NOT NULL,
        PRIMARY KEY (jobId, chunkIndex)
      );

      CREATE TABLE IF NOT EXISTS transcript_segments (
        id TEXT PRIMARY KEY,
        jobId TEXT NOT NULL,
        chunkIndex INTEGER NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        text TEXT NOT NULL,
        language TEXT NOT NULL,
        speakerId TEXT NOT NULL,
        confidence REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ts_job_time ON transcript_segments(jobId, startTime);

      CREATE TABLE IF NOT EXISTS speakers (
        id TEXT NOT NULL,
        jobId TEXT NOT NULL,
        speakerLabel TEXT NOT NULL,
        displayName TEXT NOT NULL,
        totalDurationSeconds REAL NOT NULL DEFAULT 0,
        segmentCount INTEGER NOT NULL DEFAULT 0,
        sampleAudioPath TEXT,
        sampleStart REAL,
        sampleEnd REAL,
        PRIMARY KEY (jobId, id)
      );

      CREATE TABLE IF NOT EXISTS audio_events (
        id TEXT PRIMARY KEY,
        jobId TEXT NOT NULL,
        chunkIndex INTEGER NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        eventType TEXT NOT NULL,
        rawLabel TEXT NOT NULL,
        confidence REAL NOT NULL,
        trackName TEXT NOT NULL DEFAULT 'mix'
      );
      CREATE INDEX IF NOT EXISTS idx_ae_job_time ON audio_events(jobId, startTime);

      CREATE TABLE IF NOT EXISTS highlight_candidates (
        id TEXT PRIMARY KEY,
        jobId TEXT NOT NULL,
        title TEXT NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        duration REAL NOT NULL,
        score INTEGER NOT NULL,
        category TEXT NOT NULL,
        languagesJson TEXT NOT NULL,
        speakersJson TEXT NOT NULL,
        transcriptExcerpt TEXT NOT NULL,
        whatHappened TEXT NOT NULL,
        whyDetected TEXT NOT NULL,
        whatSpeakersSaid TEXT NOT NULL,
        audioEventsSummary TEXT NOT NULL,
        whyInteresting TEXT NOT NULL,
        confidence REAL NOT NULL,
        promptRelevance REAL NOT NULL,
        sourceWindowIdsJson TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hc_job_score ON highlight_candidates(jobId, score DESC);

      CREATE TABLE IF NOT EXISTS export_queue_items (
        id TEXT PRIMARY KEY,
        sortOrder INTEGER NOT NULL,
        jobId TEXT,
        candidateId TEXT,
        sourceVideoId TEXT NOT NULL,
        sourceVideoUrl TEXT NOT NULL,
        sourceTitle TEXT NOT NULL,
        title TEXT NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        duration REAL NOT NULL,
        category TEXT NOT NULL,
        transcriptExcerpt TEXT NOT NULL,
        aiExplanation TEXT NOT NULL,
        highlightScore INTEGER NOT NULL DEFAULT 0,
        mode TEXT NOT NULL,
        container TEXT NOT NULL,
        selectedResolution TEXT,
        outputDirectory TEXT NOT NULL,
        status TEXT NOT NULL,
        exportedFilePath TEXT,
        exportedFileSize INTEGER,
        encoderUsed TEXT,
        error TEXT,
        youtubeVideoId TEXT,
        youtubeUrl TEXT,
        uploadStatus TEXT,
        uploadProgressPercent REAL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_eq_sort ON export_queue_items(sortOrder ASC);

      CREATE TABLE IF NOT EXISTS exported_clips (
        id TEXT PRIMARY KEY,
        queueItemId TEXT NOT NULL,
        filePath TEXT NOT NULL,
        fileSize INTEGER NOT NULL,
        duration REAL NOT NULL,
        resolution TEXT NOT NULL,
        fps REAL NOT NULL,
        encoderUsed TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS youtube_channels (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        customUrl TEXT,
        thumbnailUrl TEXT,
        subscriberCount TEXT,
        updatedAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS youtube_uploads (
        id TEXT PRIMARY KEY,
        queueItemId TEXT NOT NULL,
        channelId TEXT NOT NULL,
        youtubeVideoId TEXT,
        youtubeUrl TEXT,
        status TEXT NOT NULL,
        bytesUploaded INTEGER NOT NULL DEFAULT 0,
        totalBytes INTEGER NOT NULL DEFAULT 0,
        percent REAL NOT NULL DEFAULT 0,
        resumableSessionUri TEXT,
        error TEXT,
        updatedAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS clip_metadata (
        clipId TEXT PRIMARY KEY,
        titleSuggestionsJson TEXT NOT NULL,
        selectedTitle TEXT NOT NULL,
        description TEXT NOT NULL,
        tagsJson TEXT NOT NULL,
        hashtagsJson TEXT NOT NULL,
        suggestedCategory TEXT NOT NULL,
        modelUsed TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS thumbnail_candidates (
        id TEXT PRIMARY KEY,
        clipId TEXT NOT NULL,
        filePath TEXT NOT NULL,
        sourceFramePath TEXT,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        format TEXT NOT NULL,
        selected INTEGER NOT NULL DEFAULT 0,
        modelUsed TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_tc_clip ON thumbnail_candidates(clipId);

      CREATE TABLE IF NOT EXISTS thumbnail_style_profiles (
        id TEXT PRIMARY KEY,
        channelId TEXT NOT NULL,
        channelTitle TEXT NOT NULL,
        sampleCount INTEGER NOT NULL DEFAULT 0,
        dominantColorsJson TEXT NOT NULL,
        avgBrightness REAL NOT NULL,
        avgContrast REAL NOT NULL,
        avgSaturation REAL NOT NULL,
        textPlacement TEXT NOT NULL,
        composition TEXT NOT NULL,
        brandingNotes TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS application_settings (
        key TEXT PRIMARY KEY,
        valueJson TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
    `);
  }

  private save(): void {
    if (!this.db) return;
    try {
      const binary = this.db.export();
      fs.writeFileSync(this.dbPath, Buffer.from(binary));
    } catch (e) {
      console.error('Failed to persist SQLite database to disk:', e);
    }
  }

  async addHistory(item: ExportHistoryItem): Promise<void> {
    await this.init();
    if (!this.db) return;

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO export_history (
        id, videoId, title, videoUrl, startTime, endTime, duration,
        resolution, fps, container, mode, encoderUsed, filePath,
        fileSize, createdAt, status, thumbnailUrl
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `);

    stmt.run([
      item.id,
      item.videoId,
      item.title,
      item.videoUrl,
      item.startTime,
      item.endTime,
      item.duration,
      item.resolution,
      item.fps,
      item.container,
      item.mode,
      item.encoderUsed,
      item.filePath,
      item.fileSize,
      item.createdAt,
      item.status,
      item.thumbnailUrl || '',
    ]);
    stmt.free();
    this.save();
  }

  async getHistory(): Promise<ExportHistoryItem[]> {
    await this.init();
    if (!this.db) return [];

    const res = this.db.exec(
      'SELECT * FROM export_history ORDER BY datetime(createdAt) DESC LIMIT 100;'
    );
    if (res.length === 0) return [];

    const { columns, values } = res[0];
    return values.map((row) => {
      const item: any = {};
      columns.forEach((col, idx) => {
        item[col] = row[idx];
      });
      return item as ExportHistoryItem;
    });
  }

  async deleteHistory(id: string): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM export_history WHERE id = ?;', [id]);
    this.save();
  }

  async clearHistory(): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM export_history;');
    this.save();
  }

  private queryRows<T = Record<string, any>>(sql: string, params: any[] = []): T[] {
    if (!this.db) return [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  // =====================================================================
  // Livestreams & Analysis Jobs
  // =====================================================================

  async upsertLivestream(stream: {
    id: string;
    videoId: string;
    url: string;
    title: string;
    channel: string;
    durationSeconds: number;
    thumbnailUrl?: string;
    localMediaPath?: string;
    createdAt: string;
  }): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO livestreams
       (id, videoId, url, title, channel, durationSeconds, thumbnailUrl, localMediaPath, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        stream.id,
        stream.videoId,
        stream.url,
        stream.title,
        stream.channel,
        stream.durationSeconds,
        stream.thumbnailUrl || '',
        stream.localMediaPath || '',
        stream.createdAt,
      ]
    );
    this.save();
  }

  async upsertAnalysisJob(job: AnalysisJobSummary): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO analysis_jobs
       (jobId, videoId, videoUrl, title, channel, durationSeconds, userPrompt,
        status, currentStage, overallProgress, currentOperation, elapsedSeconds,
        error, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        job.jobId,
        job.videoId,
        job.videoUrl,
        job.title,
        job.channel,
        job.durationSeconds,
        job.userPrompt || '',
        job.status,
        job.currentStage,
        job.overallProgress,
        job.currentOperation,
        job.elapsedSeconds,
        job.error || '',
        job.createdAt,
        job.updatedAt,
      ]
    );
    this.save();
  }

  async listAnalysisJobs(): Promise<AnalysisJobSummary[]> {
    await this.init();
    return this.queryRows<AnalysisJobSummary>(
      'SELECT * FROM analysis_jobs ORDER BY datetime(updatedAt) DESC LIMIT 50;'
    );
  }

  async saveHighlightCandidates(jobId: string, candidates: HighlightCandidate[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM highlight_candidates WHERE jobId = ?;', [jobId]);
    for (const c of candidates) {
      this.db.run(
        `INSERT INTO highlight_candidates (
          id, jobId, title, startTime, endTime, duration, score, category,
          languagesJson, speakersJson, transcriptExcerpt, whatHappened, whyDetected,
          whatSpeakersSaid, audioEventsSummary, whyInteresting, confidence,
          promptRelevance, sourceWindowIdsJson
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          c.id,
          jobId,
          c.title,
          c.start,
          c.end,
          c.duration,
          c.score,
          c.category,
          JSON.stringify(c.languages),
          JSON.stringify(c.speakers),
          c.transcript_excerpt,
          c.what_happened,
          c.why_detected,
          c.what_speakers_said,
          c.audio_events_summary,
          c.why_interesting,
          c.confidence,
          c.prompt_relevance,
          JSON.stringify(c.source_window_ids),
        ]
      );
    }
    this.save();
  }

  async getHighlightCandidates(jobId: string): Promise<HighlightCandidate[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM highlight_candidates WHERE jobId = ? ORDER BY score DESC, startTime ASC;',
      [jobId]
    );
    return rows.map((r) => ({
      id: r.id,
      job_id: r.jobId,
      title: r.title,
      start: r.startTime,
      end: r.endTime,
      duration: r.duration,
      score: r.score,
      category: r.category,
      languages: JSON.parse(r.languagesJson || '[]'),
      speakers: JSON.parse(r.speakersJson || '[]'),
      transcript_excerpt: r.transcriptExcerpt,
      what_happened: r.whatHappened,
      why_detected: r.whyDetected,
      what_speakers_said: r.whatSpeakersSaid,
      audio_events_summary: r.audioEventsSummary,
      why_interesting: r.whyInteresting,
      confidence: r.confidence,
      prompt_relevance: r.promptRelevance,
      source_window_ids: JSON.parse(r.sourceWindowIdsJson || '[]'),
    }));
  }

  async saveSpeakers(jobId: string, speakers: SpeakerProfile[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    for (const s of speakers) {
      this.db.run(
        `INSERT OR REPLACE INTO speakers
         (id, jobId, speakerLabel, displayName, totalDurationSeconds, segmentCount, sampleAudioPath, sampleStart, sampleEnd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          s.id,
          jobId,
          s.speaker_label,
          s.display_name,
          s.total_duration_seconds,
          s.segment_count,
          s.sample_audio_path || null,
          s.sample_start ?? null,
          s.sample_end ?? null,
        ]
      );
    }
    this.save();
  }

  async getSpeakers(jobId: string): Promise<SpeakerProfile[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM speakers WHERE jobId = ? ORDER BY totalDurationSeconds DESC;',
      [jobId]
    );
    return rows.map((r) => ({
      id: r.id,
      job_id: r.jobId,
      speaker_label: r.speakerLabel,
      display_name: r.displayName,
      total_duration_seconds: r.totalDurationSeconds,
      segment_count: r.segmentCount,
      sample_audio_path: r.sampleAudioPath,
      sample_start: r.sampleStart,
      sample_end: r.sampleEnd,
    }));
  }

  async saveTranscriptSegments(jobId: string, segments: TranscriptSegment[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM transcript_segments WHERE jobId = ?;', [jobId]);
    for (const s of segments) {
      this.db.run(
        `INSERT INTO transcript_segments
         (id, jobId, chunkIndex, startTime, endTime, text, language, speakerId, confidence)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [s.id, jobId, s.chunk_index, s.start, s.end, s.text, s.language, s.speakerId, s.confidence]
      );
    }
    this.save();
  }

  async getTranscriptSegments(jobId: string): Promise<TranscriptSegment[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM transcript_segments WHERE jobId = ? ORDER BY startTime ASC;',
      [jobId]
    );
    return rows.map((r) => ({
      id: r.id,
      job_id: r.jobId,
      chunk_index: r.chunkIndex,
      start: r.startTime,
      end: r.endTime,
      text: r.text,
      language: r.language,
      speakerId: r.speakerId,
      confidence: r.confidence,
    }));
  }

  async saveAudioEvents(jobId: string, events: AudioEventRecord[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM audio_events WHERE jobId = ?;', [jobId]);
    for (const e of events) {
      this.db.run(
        `INSERT INTO audio_events
         (id, jobId, chunkIndex, startTime, endTime, eventType, rawLabel, confidence, trackName)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [e.id, jobId, e.chunk_index, e.start, e.end, e.event_type, e.raw_label, e.confidence, e.track_name]
      );
    }
    this.save();
  }

  async getAudioEvents(jobId: string): Promise<AudioEventRecord[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM audio_events WHERE jobId = ? ORDER BY startTime ASC;',
      [jobId]
    );
    return rows.map((r) => ({
      id: r.id,
      job_id: r.jobId,
      chunk_index: r.chunkIndex,
      start: r.startTime,
      end: r.endTime,
      event_type: r.eventType,
      raw_label: r.rawLabel,
      confidence: r.confidence,
      track_name: r.trackName,
    }));
  }

  async deleteAnalysisJob(jobId: string): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM analysis_jobs WHERE jobId = ?;', [jobId]);
    this.db.run('DELETE FROM highlight_candidates WHERE jobId = ?;', [jobId]);
    this.db.run('DELETE FROM speakers WHERE jobId = ?;', [jobId]);
    this.db.run('DELETE FROM transcript_segments WHERE jobId = ?;', [jobId]);
    this.db.run('DELETE FROM audio_events WHERE jobId = ?;', [jobId]);
    this.save();
  }

  // =====================================================================
  // Persistent Export Queue, Metadata, Thumbnails & YouTube Publishing
  // =====================================================================

  async upsertQueueItem(item: ExportQueueItem): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO export_queue_items (
        id, sortOrder, jobId, candidateId, sourceVideoId, sourceVideoUrl, sourceTitle,
        title, startTime, endTime, duration, category, transcriptExcerpt, aiExplanation,
        highlightScore, mode, container, selectedResolution, outputDirectory, status,
        exportedFilePath, exportedFileSize, encoderUsed, error,
        youtubeVideoId, youtubeUrl, uploadStatus, uploadProgressPercent, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        item.id,
        item.sortOrder,
        item.jobId || null,
        item.candidateId || null,
        item.sourceVideoId,
        item.sourceVideoUrl,
        item.sourceTitle,
        item.title,
        item.startTime,
        item.endTime,
        item.duration,
        item.category,
        item.transcriptExcerpt,
        item.aiExplanation,
        item.highlightScore,
        item.mode,
        item.container,
        item.selectedResolution || null,
        item.outputDirectory,
        item.status,
        item.exportedFilePath || null,
        item.exportedFileSize ?? null,
        item.encoderUsed || null,
        item.error || null,
        item.youtubeVideoId || null,
        item.youtubeUrl || null,
        item.uploadStatus || 'idle',
        item.uploadProgressPercent ?? 0,
        item.createdAt,
        item.updatedAt,
      ]
    );
    if (item.metadata) {
      await this.saveClipMetadata(item.metadata);
    }
    if (item.thumbnails && item.thumbnails.length > 0) {
      await this.saveThumbnailCandidates(item.id, item.thumbnails);
    }
    this.save();
  }

  async getQueueItems(): Promise<ExportQueueItem[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM export_queue_items ORDER BY sortOrder ASC, datetime(createdAt) ASC;'
    );
    const results: ExportQueueItem[] = [];
    for (const r of rows) {
      const metadata = await this.getClipMetadata(r.id);
      const thumbnails = await this.getThumbnailCandidates(r.id);
      results.push({
        id: r.id,
        sortOrder: r.sortOrder,
        jobId: r.jobId || undefined,
        candidateId: r.candidateId || undefined,
        sourceVideoId: r.sourceVideoId,
        sourceVideoUrl: r.sourceVideoUrl,
        sourceTitle: r.sourceTitle,
        title: r.title,
        startTime: r.startTime,
        endTime: r.endTime,
        duration: r.duration,
        category: r.category,
        transcriptExcerpt: r.transcriptExcerpt,
        aiExplanation: r.aiExplanation,
        highlightScore: r.highlightScore,
        mode: r.mode,
        container: r.container,
        selectedResolution: r.selectedResolution || undefined,
        outputDirectory: r.outputDirectory,
        status: r.status,
        exportedFilePath: r.exportedFilePath || undefined,
        exportedFileSize: r.exportedFileSize ?? undefined,
        encoderUsed: r.encoderUsed || undefined,
        error: r.error || undefined,
        metadata: metadata || undefined,
        thumbnails,
        youtubeVideoId: r.youtubeVideoId || undefined,
        youtubeUrl: r.youtubeUrl || undefined,
        uploadStatus: r.uploadStatus || 'idle',
        uploadProgressPercent: r.uploadProgressPercent ?? 0,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      });
    }
    return results;
  }

  async removeQueueItem(id: string): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM export_queue_items WHERE id = ?;', [id]);
    this.db.run('DELETE FROM clip_metadata WHERE clipId = ?;', [id]);
    this.db.run('DELETE FROM thumbnail_candidates WHERE clipId = ?;', [id]);
    this.save();
  }

  async reorderQueueItems(orderedIds: string[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    orderedIds.forEach((id, index) => {
      this.db?.run('UPDATE export_queue_items SET sortOrder = ? WHERE id = ?;', [index, id]);
    });
    this.save();
  }

  async saveClipMetadata(meta: ClipMetadataRecord): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO clip_metadata
       (clipId, titleSuggestionsJson, selectedTitle, description, tagsJson, hashtagsJson, suggestedCategory, modelUsed, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        meta.clipId,
        JSON.stringify(meta.titleSuggestions),
        meta.selectedTitle,
        meta.description,
        JSON.stringify(meta.tags),
        JSON.stringify(meta.hashtags),
        meta.suggestedCategory,
        meta.modelUsed,
        meta.updatedAt,
      ]
    );
    this.save();
  }

  async getClipMetadata(clipId: string): Promise<ClipMetadataRecord | null> {
    await this.init();
    const rows = this.queryRows<any>('SELECT * FROM clip_metadata WHERE clipId = ?;', [clipId]);
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      clipId: r.clipId,
      titleSuggestions: JSON.parse(r.titleSuggestionsJson || '[]'),
      selectedTitle: r.selectedTitle,
      description: r.description,
      tags: JSON.parse(r.tagsJson || '[]'),
      hashtags: JSON.parse(r.hashtagsJson || '[]'),
      suggestedCategory: r.suggestedCategory,
      modelUsed: r.modelUsed,
      updatedAt: r.updatedAt,
    };
  }

  async saveThumbnailCandidates(clipId: string, thumbs: ThumbnailCandidateRecord[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM thumbnail_candidates WHERE clipId = ?;', [clipId]);
    for (const t of thumbs) {
      this.db.run(
        `INSERT INTO thumbnail_candidates
         (id, clipId, filePath, sourceFramePath, width, height, format, selected, modelUsed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          t.id,
          clipId,
          t.filePath,
          t.sourceFramePath || null,
          t.width,
          t.height,
          t.format,
          t.selected ? 1 : 0,
          t.modelUsed || null,
        ]
      );
    }
    this.save();
  }

  async getThumbnailCandidates(clipId: string): Promise<ThumbnailCandidateRecord[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM thumbnail_candidates WHERE clipId = ?;',
      [clipId]
    );
    return rows.map((r) => ({
      id: r.id,
      clipId: r.clipId,
      filePath: r.filePath,
      sourceFramePath: r.sourceFramePath || undefined,
      width: r.width,
      height: r.height,
      format: r.format,
      selected: Boolean(r.selected),
      modelUsed: r.modelUsed || undefined,
    }));
  }

  async selectThumbnailCandidate(clipId: string, thumbId: string): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('UPDATE thumbnail_candidates SET selected = 0 WHERE clipId = ?;', [clipId]);
    this.db.run('UPDATE thumbnail_candidates SET selected = 1 WHERE clipId = ? AND id = ?;', [
      clipId,
      thumbId,
    ]);
    this.save();
  }

  async saveThumbnailStyleProfile(profile: ThumbnailStyleProfileRecord): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO thumbnail_style_profiles
       (id, channelId, channelTitle, sampleCount, dominantColorsJson, avgBrightness, avgContrast, avgSaturation, textPlacement, composition, brandingNotes, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        profile.id,
        profile.channelId,
        profile.channelTitle,
        profile.sampleCount,
        JSON.stringify(profile.dominantColors),
        profile.avgBrightness,
        profile.avgContrast,
        profile.avgSaturation,
        profile.textPlacement,
        profile.composition,
        profile.brandingNotes,
        profile.createdAt,
      ]
    );
    this.save();
  }

  async listThumbnailStyleProfiles(): Promise<ThumbnailStyleProfileRecord[]> {
    await this.init();
    const rows = this.queryRows<any>(
      'SELECT * FROM thumbnail_style_profiles ORDER BY datetime(createdAt) DESC;'
    );
    return rows.map((r) => ({
      id: r.id,
      channelId: r.channelId,
      channelTitle: r.channelTitle,
      sampleCount: r.sampleCount,
      dominantColors: JSON.parse(r.dominantColorsJson || '[]'),
      avgBrightness: r.avgBrightness,
      avgContrast: r.avgContrast,
      avgSaturation: r.avgSaturation,
      textPlacement: r.textPlacement,
      composition: r.composition,
      brandingNotes: r.brandingNotes,
      createdAt: r.createdAt,
    }));
  }

  async saveYouTubeChannels(channels: YouTubeChannelInfo[]): Promise<void> {
    await this.init();
    if (!this.db) return;
    const now = new Date().toISOString();
    for (const ch of channels) {
      this.db.run(
        `INSERT OR REPLACE INTO youtube_channels
         (id, title, customUrl, thumbnailUrl, subscriberCount, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?);`,
        [ch.id, ch.title, ch.customUrl || '', ch.thumbnailUrl || '', ch.subscriberCount || '', now]
      );
    }
    this.save();
  }

  async getYouTubeChannels(): Promise<YouTubeChannelInfo[]> {
    await this.init();
    return this.queryRows<YouTubeChannelInfo>('SELECT id, title, customUrl, thumbnailUrl, subscriberCount FROM youtube_channels;');
  }

  async upsertYouTubeUpload(rec: YouTubeUploadRecord): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO youtube_uploads
       (id, queueItemId, channelId, youtubeVideoId, youtubeUrl, status, bytesUploaded, totalBytes, percent, resumableSessionUri, error, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        rec.id,
        rec.queueItemId,
        rec.channelId,
        rec.youtubeVideoId || null,
        rec.youtubeUrl || null,
        rec.status,
        rec.bytesUploaded,
        rec.totalBytes,
        rec.percent,
        rec.resumableSessionUri || null,
        rec.error || null,
        rec.updatedAt,
      ]
    );
    this.save();
  }

  async getYouTubeUploadByQueueItem(queueItemId: string): Promise<YouTubeUploadRecord | null> {
    await this.init();
    const rows = this.queryRows<YouTubeUploadRecord>(
      'SELECT * FROM youtube_uploads WHERE queueItemId = ? ORDER BY datetime(updatedAt) DESC LIMIT 1;',
      [queueItemId]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async saveExportedClipRecord(clip: {
    id: string;
    queueItemId: string;
    filePath: string;
    fileSize: number;
    duration: number;
    resolution: string;
    fps: number;
    encoderUsed: string;
    createdAt: string;
  }): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run(
      `INSERT OR REPLACE INTO exported_clips
       (id, queueItemId, filePath, fileSize, duration, resolution, fps, encoderUsed, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        clip.id,
        clip.queueItemId,
        clip.filePath,
        clip.fileSize,
        clip.duration,
        clip.resolution,
        clip.fps,
        clip.encoderUsed,
        clip.createdAt,
      ]
    );
    this.save();
  }
}
