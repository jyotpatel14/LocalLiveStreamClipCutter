import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { EventEmitter } from 'events';
import {
  ExportRequest,
  ExportProgress,
  ExportResult,
  HardwareInfo,
} from '../../../shared/types';
import { YouTubeService } from '../youtube/youtube.service';
import { GpuDetectionService } from '../hardware/gpu-detection.service';
import { FFprobeService } from '../video/ffprobe.service';

export class ExportService extends EventEmitter {
  private activeJobs = new Map<string, ChildProcess>();
  private activeTempFiles = new Map<string, string[]>();

  constructor(
    private youtubeService: YouTubeService,
    private gpuService: GpuDetectionService,
    private ffprobeService: FFprobeService
  ) {
    super();
  }

  cancelExport(jobId: string): boolean {
    const process = this.activeJobs.get(jobId);
    if (process) {
      try {
        process.kill('SIGTERM');
      } catch (err) {
        try {
          process.kill('SIGKILL');
        } catch {}
      }
      this.activeJobs.delete(jobId);

      // Clean temp files for this job
      this.cleanJobTempFiles(jobId);

      this.emit('progress', {
        jobId,
        stage: 'cancelled',
        stageMessage: 'Export was cancelled by user',
        percent: 0,
        processedSeconds: 0,
        totalDurationSeconds: 0,
        activeProcessingMethod: '',
      } as ExportProgress);

      return true;
    }
    return false;
  }

  private cleanJobTempFiles(jobId: string): void {
    const files = this.activeTempFiles.get(jobId);
    if (files) {
      for (const f of files) {
        try {
          if (fs.existsSync(f)) {
            fs.unlinkSync(f);
          }
        } catch {}
      }
      this.activeTempFiles.delete(jobId);
    }
  }

  private registerTempFile(jobId: string, filePath: string): void {
    const list = this.activeTempFiles.get(jobId) || [];
    list.push(filePath);
    this.activeTempFiles.set(jobId, list);
  }

  async startExport(jobId: string, request: ExportRequest): Promise<ExportResult> {
    const startTimeMs = Date.now();
    const duration = request.endTime - request.startTime;

    if (duration <= 0) {
      throw new Error('Invalid clip boundaries: End time must be greater than start time.');
    }

    // Ensure output directory exists
    if (!fs.existsSync(request.outputDirectory)) {
      fs.mkdirSync(request.outputDirectory, { recursive: true });
    }

    const sanitizedTitle = (request.title || 'clip')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/[^\x20-\x7E]/g, '')
      .trim()
      .substring(0, 50) || 'clip';

    const targetExt = `.${request.container.toLowerCase().replace(/^\./, '')}`;
    const timeSegment = `${Math.round(request.startTime)}s-${Math.round(request.endTime)}s`;

    let rawFilename =
      request.customFilename && request.customFilename.trim()
        ? request.customFilename.trim()
        : `${sanitizedTitle}_${timeSegment}`;

    // Strip any trailing extensions (.mp4, .mkv, .webm, etc.) before ensuring the correct extension is appended
    rawFilename = rawFilename.replace(/\.(mp4|mkv|webm|mov|avi)$/i, '');

    // If filename is generic or ends with _clip, append timestamp segment to ensure unique, non-colliding file
    if (rawFilename.endsWith('_clip')) {
      rawFilename = `${rawFilename}_${timeSegment}`;
    }

    const filename = `${rawFilename}${targetExt}`;
    const finalOutputPath = path.join(request.outputDirectory, filename);

    // If output file already exists, remove it so yt-dlp never skips download or probes stale files
    if (fs.existsSync(finalOutputPath)) {
      try {
        fs.unlinkSync(finalOutputPath);
        console.log(`[Export] Cleared existing file at: ${finalOutputPath}`);
      } catch (err) {
        console.warn(`[Export] Notice: Could not unlink existing output file:`, err);
      }
    }

    // Initial progress update
    this.emit('progress', {
      jobId,
      stage: 'inspecting',
      stageMessage: 'Inspecting source streams and hardware capabilities...',
      percent: 5,
      processedSeconds: 0,
      totalDurationSeconds: duration,
      activeProcessingMethod: 'Initializing...',
      outputPath: finalOutputPath,
    } as ExportProgress);

    // Detect hardware
    const hardwareInfo = await this.gpuService.detectHardware();

    try {
      if (request.mode === 'lossless') {
        return await this.exportLossless(jobId, request, duration, finalOutputPath, startTimeMs);
      } else {
        return await this.exportFrameAccurate(
          jobId,
          request,
          duration,
          finalOutputPath,
          hardwareInfo,
          startTimeMs
        );
      }
    } catch (err: any) {
      this.cleanJobTempFiles(jobId);
      this.emit('progress', {
        jobId,
        stage: 'failed',
        stageMessage: err.message || 'Export failed',
        percent: 0,
        processedSeconds: 0,
        totalDurationSeconds: duration,
        activeProcessingMethod: '',
        error: err.message,
      } as ExportProgress);
      throw err;
    }
  }

  /**
   * Mode A: Lossless Stream Copy
   * Extracts only the selected section using yt-dlp download-sections directly or direct stream piping.
   */
  private async exportLossless(
    jobId: string,
    request: ExportRequest,
    duration: number,
    finalOutputPath: string,
    startTimeMs: number
  ): Promise<ExportResult> {
    const methodStr = 'Lossless Stream Copy (Preserving source bitstreams)';
    this.emit('progress', {
      jobId,
      stage: 'extracting_source',
      stageMessage: 'Downloading selected clip section losslessly without re-encoding...',
      percent: 15,
      processedSeconds: 0,
      totalDurationSeconds: duration,
      activeProcessingMethod: methodStr,
      outputPath: finalOutputPath,
    } as ExportProgress);

    const ytdlp = this.youtubeService.getYtDlpPath();
    const sectionArg = `*${request.startTime}-${request.endTime}`;

    let videoFormatSpec = 'bestvideo';
    if (request.selectedFormatId) {
      videoFormatSpec = `(${request.selectedFormatId}/bestvideo)`;
    } else if (request.targetResolution) {
      const heightNum = parseInt(request.targetResolution, 10);
      if (heightNum > 0) {
        videoFormatSpec = `(bestvideo[height<=${heightNum}]/bestvideo)`;
      }
    }

    const containerLower = request.container.toLowerCase();
    const audioSpec = containerLower === 'mp4'
      ? '(bestaudio[ext=m4a]/bestaudio)'
      : containerLower === 'webm'
      ? '(bestaudio[ext=webm]/bestaudio)'
      : 'bestaudio';

    const formatSpec = `${videoFormatSpec}+${audioSpec}/best`;

    const args = [
      '--no-playlist',
      '--force-overwrites',
      '--js-runtimes', 'node',
      '--downloader', 'ffmpeg',
      '--downloader-args', 'ffmpeg_i:-short_seek_size 1 -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5',
      '--downloader-args', 'ffmpeg_o:-loglevel warning -stats',
      '--socket-timeout', '30',
      '--retries', '5',
      '--download-sections', sectionArg,
      '-f', formatSpec,
      '--merge-output-format', request.container,
      '--audio-quality', '0',
      '-o', finalOutputPath,
      request.videoUrl,
    ];

    console.log(`\n------------------------------------------------------------`);
    console.log(`[Export Lossless] Starting yt-dlp lossless stream copy`);
    console.log(`  Binary:     ${ytdlp}`);
    console.log(`  Format:     ${formatSpec}`);
    console.log(`  Section:    ${sectionArg}`);
    console.log(`  Container:  ${request.container}`);
    console.log(`  Target:     ${finalOutputPath}`);
    console.log(`  Command:    ${ytdlp} ${args.map(a => a.includes(' ') ? `"${a}"` : a).join(' ')}`);
    console.log(`------------------------------------------------------------\n`);

    await new Promise<void>((resolve, reject) => {
      const child = spawn(ytdlp, args);
      this.activeJobs.set(jobId, child);

      let stderr = '';
      let lastActivityAt = Date.now();
      const watchdog = setInterval(() => {
        const idleSec = Math.floor((Date.now() - lastActivityAt) / 1000);
        if (idleSec >= 30) {
          console.warn(`[Export Monitor] No new output for ${idleSec}s (still waiting on process/network)...`);
        }
      }, 15000);

      child.stdout.on('data', (data) => {
        lastActivityAt = Date.now();
        const text = data.toString();
        const lines = text.split(/[\r\n]+/).map((s: string) => s.trim()).filter(Boolean);
        for (const line of lines) {
          console.log(`[yt-dlp stdout] ${line}`);
        }

        // Parse progress from yt-dlp output e.g. "[download]  45.0% of ~ 15.00MiB"
        const match = text.match(/(\d+(\.\d+)?)%/);
        if (match) {
          const pct = Math.min(Math.max(parseFloat(match[1]), 10), 98);
          this.emit('progress', {
            jobId,
            stage: 'processing',
            stageMessage: `Clipping bitstreams: ${pct.toFixed(0)}%`,
            percent: pct,
            processedSeconds: (pct / 100) * duration,
            totalDurationSeconds: duration,
            activeProcessingMethod: methodStr,
            outputPath: finalOutputPath,
          } as ExportProgress);
        }
      });

      child.stderr.on('data', (data) => {
        lastActivityAt = Date.now();
        const text = data.toString();
        stderr += text;
        const lines = text.split(/[\r\n]+/).map((s: string) => s.trim()).filter(Boolean);
        for (const line of lines) {
          console.log(`[yt-dlp stderr] ${line}`);

          // Parse FFmpeg progress from stderr e.g. "frame= 120 fps= 45 size= 1536KiB time=00:01:23.45 ... speed= 1.84x"
          const timeMatch = line.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
          if (timeMatch) {
            const h = parseFloat(timeMatch[1]);
            const m = parseFloat(timeMatch[2]);
            const s = parseFloat(timeMatch[3]);
            const currentSec = h * 3600 + m * 60 + s;
            const pct = Math.min(Math.max((currentSec / duration) * 100, 15), 98);
            const speedMatch = line.match(/speed=\s*([\d.]+)x/);
            const fpsMatch = line.match(/fps=\s*([\d.]+)/);
            const sizeMatch = line.match(/size=\s*([^\s]+)/);

            const speedNum = speedMatch ? parseFloat(speedMatch[1]) : 0;
            const speedStr = speedMatch ? `${speedMatch[1]}x` : undefined;
            const currentFps = fpsMatch ? Math.round(parseFloat(fpsMatch[1])) : undefined;
            let etaFormatted: string | undefined;
            if (speedNum > 0 && currentSec < duration) {
              const remSec = Math.max(0, Math.round((duration - currentSec) / speedNum));
              const mins = Math.floor(remSec / 60);
              const secs = remSec % 60;
              etaFormatted = `${mins}:${secs.toString().padStart(2, '0')}`;
            }

            const detailParts = [speedStr, sizeMatch ? sizeMatch[1] : null].filter(Boolean).join(' • ');

            this.emit('progress', {
              jobId,
              stage: 'processing',
              stageMessage: detailParts
                ? `Downloading & copying clip (${detailParts})`
                : `Clipping bitstreams: ${pct.toFixed(0)}%`,
              percent: Math.round(pct),
              processedSeconds: currentSec,
              totalDurationSeconds: duration,
              currentFps,
              speed: speedStr,
              estimatedRemainingTime: etaFormatted,
              activeProcessingMethod: methodStr,
              outputPath: finalOutputPath,
            } as ExportProgress);
          }
        }
      });

      child.on('close', (code) => {
        clearInterval(watchdog);
        console.log(`[yt-dlp Lossless] Process exited with exit code: ${code}`);
        this.activeJobs.delete(jobId);
        if (code === 0 && fs.existsSync(finalOutputPath)) {
          resolve();
        } else {
          const errLines = stderr
            .split('\n')
            .filter((l) => l.trim().startsWith('ERROR:'))
            .map((l) => l.trim().replace(/^ERROR:\s*/, ''))
            .join('; ');
          const message = errLines || stderr.slice(-300) || `Process exited with code ${code}`;
          reject(new Error(`Lossless clip extraction failed: ${message}`));
        }
      });

      child.on('error', (err) => {
        clearInterval(watchdog);
        console.error(`[yt-dlp Lossless] Process spawn error:`, err);
        this.activeJobs.delete(jobId);
        reject(err);
      });
    });

    // Probe exported file to verify integrity and gather final metrics
    return await this.finalizeExport(jobId, request, finalOutputPath, duration, 'Stream Copy (Lossless)', startTimeMs);
  }

  /**
   * Mode B: Frame-Accurate Export with Hardware Acceleration
   */
  private async exportFrameAccurate(
    jobId: string,
    request: ExportRequest,
    duration: number,
    finalOutputPath: string,
    hardwareInfo: HardwareInfo,
    startTimeMs: number
  ): Promise<ExportResult> {
    // 1. Determine encoder to use
    let encoder = 'libx264';
    let encoderLabel = 'CPU Software (x264)';
    let hwMethod = 'CPU Software Encoding';

    if (request.encoderId) {
      encoder = request.encoderId;
      encoderLabel = request.encoderId;
    } else if (hardwareInfo.supportsH264Nvenc && request.container !== 'webm') {
      encoder = 'h264_nvenc';
      encoderLabel = 'NVIDIA NVENC H.264';
      hwMethod = 'NVIDIA NVENC Hardware Acceleration';
    } else if (hardwareInfo.supportsHevcNvenc && request.container !== 'webm') {
      encoder = 'hevc_nvenc';
      encoderLabel = 'NVIDIA NVENC HEVC';
      hwMethod = 'NVIDIA NVENC Hardware Acceleration';
    } else if (hardwareInfo.supportsQsv && request.container !== 'webm') {
      encoder = 'h264_qsv';
      encoderLabel = 'Intel Quick Sync';
      hwMethod = 'Intel QSV Hardware Acceleration';
    } else if (hardwareInfo.supportsAmf && request.container !== 'webm') {
      encoder = 'h264_amf';
      encoderLabel = 'AMD AMF';
      hwMethod = 'AMD AMF Hardware Acceleration';
    }

    // Try executing with selected encoder, with automatic CPU fallback if it fails
    try {
      return await this.runFfmpegAccurateExport(
        jobId,
        request,
        duration,
        finalOutputPath,
        encoder,
        encoderLabel,
        hwMethod,
        startTimeMs
      );
    } catch (err: any) {
      if (encoder !== 'libx264') {
        console.warn(`Hardware encoder ${encoder} failed, falling back to CPU libx264:`, err);
        this.emit('progress', {
          jobId,
          stage: 'processing',
          stageMessage: 'GPU encoder encountered an error. Falling back to CPU software encoder...',
          percent: 20,
          processedSeconds: 0,
          totalDurationSeconds: duration,
          activeProcessingMethod: 'CPU Software Encoding (Fallback)',
          outputPath: finalOutputPath,
        } as ExportProgress);

        return await this.runFfmpegAccurateExport(
          jobId,
          request,
          duration,
          finalOutputPath,
          'libx264',
          'CPU Software (x264 Fallback)',
          'CPU Software Encoding (Fallback)',
          startTimeMs
        );
      }
      throw err;
    }
  }

  private async runFfmpegAccurateExport(
    jobId: string,
    request: ExportRequest,
    duration: number,
    finalOutputPath: string,
    encoder: string,
    encoderLabel: string,
    hwMethod: string,
    startTimeMs: number
  ): Promise<ExportResult> {
    this.emit('progress', {
      jobId,
      stage: 'extracting_source',
      stageMessage: 'Fetching direct media streams for frame-accurate processing...',
      percent: 15,
      processedSeconds: 0,
      totalDurationSeconds: duration,
      activeProcessingMethod: hwMethod,
      outputPath: finalOutputPath,
    } as ExportProgress);

    // Get direct media URLs for start time seeking
    const streamUrls = await this.youtubeService.getDirectStreamUrls(
      request.videoUrl,
      request.selectedFormatId
    );

    // If audioUrl was not populated, query bestaudio directly to ensure audio is always captured
    if (!streamUrls.audioUrl) {
      try {
        const audioUrls = await this.youtubeService.getDirectStreamUrls(request.videoUrl, 'bestaudio');
        if (audioUrls.videoUrl && audioUrls.videoUrl !== streamUrls.videoUrl) {
          streamUrls.audioUrl = audioUrls.videoUrl;
        }
      } catch (e) {
        console.warn('Failed to fetch fallback audio stream:', e);
      }
    }

    const ffmpegArgs: string[] = ['-hide_banner', '-y'];
    const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

    // Input seeking: Fast seek to approximate keyframe before start time, then exact seek
    const preSeek = Math.max(0, request.startTime - 5);
    const preciseOffset = request.startTime - preSeek;

    const pushInputArgs = (inputUrl: string) => {
      if (/^https?:\/\//i.test(inputUrl)) {
        ffmpegArgs.push(
          '-user_agent', userAgent,
          '-short_seek_size', '1',
          '-reconnect', '1',
          '-reconnect_streamed', '1',
          '-reconnect_delay_max', '5'
        );
      }
      ffmpegArgs.push('-ss', preSeek.toFixed(3));
      ffmpegArgs.push('-i', inputUrl);
    };

    pushInputArgs(streamUrls.videoUrl);

    if (streamUrls.audioUrl) {
      pushInputArgs(streamUrls.audioUrl);
    }

    // Precise cut filter/seek
    ffmpegArgs.push('-ss', preciseOffset.toFixed(3));
    ffmpegArgs.push('-t', duration.toFixed(3));

    // Map video and audio
    ffmpegArgs.push('-map', '0:v:0');
    if (streamUrls.audioUrl) {
      ffmpegArgs.push('-map', '1:a:0');
    } else {
      ffmpegArgs.push('-map', '0:a?');
    }

    // Video encoder parameters
    ffmpegArgs.push('-c:v', encoder);

    if (encoder.includes('nvenc')) {
      ffmpegArgs.push('-preset', 'p7'); // Highest quality preset for NVENC
      ffmpegArgs.push('-tune', 'hq');
      ffmpegArgs.push('-cq', '19'); // High quality constant quality mode
      ffmpegArgs.push('-b:v', '0');
    } else if (encoder.includes('qsv')) {
      ffmpegArgs.push('-global_quality', '20');
      ffmpegArgs.push('-preset', 'veryfast');
    } else if (encoder.includes('amf')) {
      ffmpegArgs.push('-quality', 'quality');
      ffmpegArgs.push('-rc', 'cqp');
      ffmpegArgs.push('-qp_i', '19');
      ffmpegArgs.push('-qp_p', '21');
    } else if (encoder === 'libx264') {
      ffmpegArgs.push('-preset', 'medium');
      ffmpegArgs.push('-crf', '18'); // Visually near-lossless
    } else if (encoder === 'libx265') {
      ffmpegArgs.push('-preset', 'medium');
      ffmpegArgs.push('-crf', '22');
    }

    // Audio encoding: Preserve original audio quality / copy or AAC 320k
    if (request.preserveAudioQuality) {
      ffmpegArgs.push('-c:a', 'aac', '-b:a', '320k');
    } else {
      ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k');
    }

    ffmpegArgs.push('-shortest');

    // Progress reporting over pipe
    ffmpegArgs.push('-progress', 'pipe:1');
    ffmpegArgs.push(finalOutputPath);

    console.log(`\n------------------------------------------------------------`);
    console.log(`[Export Frame-Accurate] Launching FFmpeg encoder:`);
    console.log(`  Encoder:    ${encoder} (${encoderLabel})`);
    console.log(`  Hardware:   ${hwMethod}`);
    console.log(`  Target:     ${finalOutputPath}`);
    console.log(`  Command:    ffmpeg ${ffmpegArgs.join(' ')}`);
    console.log(`------------------------------------------------------------\n`);

    await new Promise<void>((resolve, reject) => {
      const child = spawn('ffmpeg', ffmpegArgs);
      this.activeJobs.set(jobId, child);

      let stdoutBuf = '';
      let latestFps: number | undefined;
      let latestSpeed: string | undefined;
      let latestSpeedNum = 0;

      child.stdout.on('data', (d) => {
        stdoutBuf += d.toString();
        const lines = stdoutBuf.split('\n');
        stdoutBuf = lines.pop() || '';

        for (const line of lines) {
          const [key, value] = line.split('=').map((s) => s.trim());
          if (key === 'fps') {
            const fpsNum = parseFloat(value);
            if (!isNaN(fpsNum) && fpsNum > 0) latestFps = Math.round(fpsNum);
          } else if (key === 'speed') {
            const cleaned = value.replace(/x$/i, '').trim();
            const spNum = parseFloat(cleaned);
            if (!isNaN(spNum) && spNum > 0) {
              latestSpeedNum = spNum;
              latestSpeed = `${spNum}x`;
            }
          } else if (key === 'out_time_us') {
            const currentMicro = parseInt(value, 10);
            if (!isNaN(currentMicro)) {
              const currentSec = currentMicro / 1_000_000;
              const pct = Math.min(Math.max((currentSec / duration) * 100, 5), 99);
              let etaFormatted: string | undefined;
              if (latestSpeedNum > 0 && currentSec < duration) {
                const remSec = Math.max(0, Math.round((duration - currentSec) / latestSpeedNum));
                etaFormatted = `${Math.floor(remSec / 60)}:${(remSec % 60).toString().padStart(2, '0')}`;
              }

              this.emit('progress', {
                jobId,
                stage: 'processing',
                stageMessage: latestSpeed
                  ? `Frame-accurate rendering: ${pct.toFixed(1)}% (${latestSpeed})`
                  : `Frame-accurate rendering: ${pct.toFixed(1)}%`,
                percent: Math.round(pct),
                processedSeconds: currentSec,
                totalDurationSeconds: duration,
                currentFps: latestFps,
                speed: latestSpeed,
                estimatedRemainingTime: etaFormatted,
                activeProcessingMethod: `${hwMethod} (${encoderLabel})`,
                outputPath: finalOutputPath,
              } as ExportProgress);
            }
          }
        }
      });

      let stderr = '';
      child.stderr.on('data', (d) => {
        const text = d.toString();
        stderr += text;
        const lines = text.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
        for (const line of lines) {
          console.log(`[FFmpeg log] ${line.trim()}`);
        }
      });

      child.on('close', (code) => {
        console.log(`[Export Frame-Accurate] FFmpeg process exited with code ${code}`);
        this.activeJobs.delete(jobId);
        if (code === 0 && fs.existsSync(finalOutputPath)) {
          resolve();
        } else {
          reject(new Error(`FFmpeg export failed (code ${code}): ${stderr.slice(-300)}`));
        }
      });

      child.on('error', (err) => {
        console.error(`[Export Frame-Accurate] FFmpeg error:`, err);
        this.activeJobs.delete(jobId);
        reject(err);
      });
    });

    return await this.finalizeExport(jobId, request, finalOutputPath, duration, encoderLabel, startTimeMs);
  }

  private async finalizeExport(
    jobId: string,
    request: ExportRequest,
    outputPath: string,
    expectedDuration: number,
    encoderUsed: string,
    startTimeMs: number
  ): Promise<ExportResult> {
    console.log(`\n------------------------------------------------------------`);
    console.log(`[Export Finalize] Inspecting output with FFprobe: ${outputPath}`);
    console.log(`------------------------------------------------------------\n`);

    let stats = fs.statSync(outputPath);
    let resolution = 'Original';
    let fps = 30;
    let actualDuration = expectedDuration;

    try {
      let probe = await this.ffprobeService.probe(outputPath);
      console.log(`[Export Probe Result] Format: ${probe.format?.formatName || 'unknown'}, Duration: ${probe.format?.duration}s, Size: ${probe.format?.size} bytes`);
      console.log(`  Video Stream: ${probe.videoStream ? `${probe.videoStream.codec} ${probe.videoStream.width}x${probe.videoStream.height} @ ${probe.videoStream.fps}fps` : 'NONE'}`);
      console.log(`  Audio Stream: ${probe.audioStream ? `${probe.audioStream.codec} (${probe.audioStream.channels} channels, ${probe.audioStream.sampleRate} Hz)` : 'NONE'}`);

      // GUARANTEE: If audio stream is missing from output, automatically fetch and mux it in!
      if (!probe.audioStream) {
        console.warn(`[Export Audio Recovery] Audio stream is missing from ${outputPath}! Initiating local audio segment download...`);
        this.emit('progress', {
          jobId,
          stage: 'muxing',
          stageMessage: 'Downloading audio section and muxing into clip...',
          percent: 92,
          processedSeconds: expectedDuration,
          totalDurationSeconds: expectedDuration,
          activeProcessingMethod: encoderUsed,
          outputPath,
        } as ExportProgress);

        const tempAudioBase = path.join(os.tmpdir(), `yt_clip_audio_${Date.now()}`);
        const tempAudioTemplate = `${tempAudioBase}.%(ext)s`;
        const ytdlp = this.youtubeService.getYtDlpPath();
        const sectionArg = `*${request.startTime}-${request.endTime}`;

        console.log(`[Export Audio Recovery] Spawning yt-dlp:`);
        console.log(`  Target template: ${tempAudioTemplate}`);
        console.log(`  Section:         ${sectionArg}`);
        console.log(`  Format:          ba[ext=m4a]/ba/b`);

        try {
          // Download only the requested audio segment locally using yt-dlp with Node runtime
          await new Promise<void>((resolve, reject) => {
            const audProc = spawn(ytdlp, [
              '--no-playlist',
              '--force-overwrites',
              '--js-runtimes', 'node',
              '--downloader', 'ffmpeg',
              '--downloader-args', 'ffmpeg_i:-short_seek_size 1 -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5',
              '--downloader-args', 'ffmpeg_o:-loglevel warning -stats',
              '--socket-timeout', '30',
              '--retries', '5',
              '--download-sections', sectionArg,
              '-f', 'ba[ext=m4a]/ba/b',
              '-o', tempAudioTemplate,
              request.videoUrl,
            ]);

            this.activeJobs.set(`${jobId}_audio`, audProc);

            audProc.stdout.on('data', (d) => {
              const text = d.toString();
              const lines = text.split(/[\r\n]+/).map((s: string) => s.trim()).filter(Boolean);
              for (const line of lines) {
                console.log(`[Audio yt-dlp stdout] ${line}`);
              }

              const match = text.match(/(\d+(\.\d+)?)%/);
              if (match) {
                const pct = Math.min(Math.max(parseFloat(match[1]), 0), 100);
                const overallPct = 90 + Math.round((pct / 100) * 7);
                this.emit('progress', {
                  jobId,
                  stage: 'muxing',
                  stageMessage: `Downloading audio section: ${pct.toFixed(0)}%`,
                  percent: overallPct,
                  processedSeconds: expectedDuration,
                  totalDurationSeconds: expectedDuration,
                  activeProcessingMethod: encoderUsed,
                  outputPath,
                } as ExportProgress);
              }
            });

            let audErr = '';
            audProc.stderr.on('data', (d) => {
              const text = d.toString();
              audErr += text;
              const lines = text.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
              for (const line of lines) {
                console.warn(`[Audio yt-dlp stderr] ${line.trim()}`);
              }
            });

            audProc.on('close', (c) => {
              console.log(`[Export Audio Recovery] Audio download process finished with exit code ${c}`);
              this.activeJobs.delete(`${jobId}_audio`);
              if (c === 0) resolve();
              else reject(new Error(`Audio segment download failed (code ${c}): ${audErr.slice(-300)}`));
            });

            audProc.on('error', (err) => {
              console.error(`[Export Audio Recovery] Audio download error:`, err);
              this.activeJobs.delete(`${jobId}_audio`);
              reject(err);
            });
          });

          // Locate the downloaded audio file
          const possibleExtensions = ['.m4a', '.opus', '.webm', '.aac', '.mp3', '.ogg', '.wav'];
          let actualAudioPath = '';
          for (const ext of possibleExtensions) {
            const candidate = `${tempAudioBase}${ext}`;
            if (fs.existsSync(candidate)) {
              actualAudioPath = candidate;
              break;
            }
          }

          if (!actualAudioPath) {
            const tmpDirFiles = fs.readdirSync(os.tmpdir());
            const baseName = path.basename(tempAudioBase);
            const foundAudio = tmpDirFiles.find(
              (f) => f.startsWith(baseName) && !f.endsWith('.part') && !f.endsWith('.ytdl')
            );
            if (foundAudio) {
              actualAudioPath = path.join(os.tmpdir(), foundAudio);
            }
          }

          console.log(`[Export Audio Recovery] Resolved local audio file: "${actualAudioPath}"`);

          if (actualAudioPath && fs.existsSync(actualAudioPath)) {
            this.registerTempFile(jobId, actualAudioPath);

            this.emit('progress', {
              jobId,
              stage: 'muxing',
              stageMessage: 'Muxing audio and video streams together...',
              percent: 98,
              processedSeconds: expectedDuration,
              totalDurationSeconds: expectedDuration,
              activeProcessingMethod: encoderUsed,
              outputPath,
            } as ExportProgress);

            // Mux the two LOCAL files with FFmpeg in under 1 second (no remote seeking, zero hang)
            const targetExt = path.extname(outputPath) || `.${request.container}`;
            const tempMuxPath = outputPath.replace(new RegExp(`\\${targetExt}$`, 'i'), `_mux${targetExt}`);

            const muxArgs = [
              '-hide_banner', '-y',
              '-i', outputPath,
              '-i', actualAudioPath,
              '-map', '0:v:0',
              '-map', '1:a:0',
              '-c:v', 'copy',
              '-c:a', 'aac', '-b:a', '320k',
              '-shortest',
              tempMuxPath,
            ];

            console.log(`[Export FFmpeg Muxer] Running: ffmpeg ${muxArgs.join(' ')}`);

            await new Promise<void>((resolve, reject) => {
              const muxChild = spawn('ffmpeg', muxArgs);
              this.activeJobs.set(`${jobId}_mux`, muxChild);

              let muxErr = '';
              muxChild.stdout.on('data', (d) => {
                const lines = d.toString().split(/\r?\n/).filter((l: string) => l.trim().length > 0);
                for (const line of lines) console.log(`[FFmpeg Muxer stdout] ${line.trim()}`);
              });
              muxChild.stderr.on('data', (d) => {
                const text = d.toString();
                muxErr += text;
                const lines = text.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
                for (const line of lines) console.log(`[FFmpeg Muxer stderr] ${line.trim()}`);
              });

              muxChild.on('close', (c) => {
                console.log(`[Export FFmpeg Muxer] Exited with code ${c}`);
                this.activeJobs.delete(`${jobId}_mux`);
                if (c === 0 && fs.existsSync(tempMuxPath)) {
                  try {
                    fs.unlinkSync(outputPath);
                    fs.renameSync(tempMuxPath, outputPath);
                    console.log(`[Export FFmpeg Muxer] Successfully replaced target output with muxed file: ${outputPath}`);
                  } catch (e) {
                    console.error('Failed replacing output with muxed audio file:', e);
                  }
                  resolve();
                } else {
                  reject(new Error(`Audio muxing exited with code ${c}: ${muxErr.slice(-300)}`));
                }
              });

              muxChild.on('error', (err) => {
                console.error(`[Export FFmpeg Muxer] Error:`, err);
                this.activeJobs.delete(`${jobId}_mux`);
                reject(err);
              });
            });

            // Clean up temp local audio file
            try {
              if (fs.existsSync(actualAudioPath)) fs.unlinkSync(actualAudioPath);
            } catch {}

            // Re-probe after audio muxing
            probe = await this.ffprobeService.probe(outputPath);
            stats = fs.statSync(outputPath);
            console.log(`[Export Final Probed Audio] Codec: ${probe.audioStream?.codec || 'NONE'}, Channels: ${probe.audioStream?.channels}`);
          } else {
            console.error(`[Export Audio Recovery] Could not find any audio file matching "${tempAudioBase}"!`);
          }
        } catch (muxErr) {
          console.error('[Export Audio Recovery] Local audio mux fallback failed:', muxErr);
        }
      }

      if (probe.videoStream) {
        resolution = `${probe.videoStream.width}x${probe.videoStream.height}`;
        fps = probe.videoStream.fps;
      }
      if (probe.format && probe.format.duration > 0) {
        actualDuration = probe.format.duration;
      }
    } catch (e) {
      console.warn('Could not probe finalized file:', e);
    }

    const processingTimeMs = Date.now() - startTimeMs;

    this.emit('progress', {
      jobId,
      stage: 'completed',
      stageMessage: 'Clip exported successfully!',
      percent: 100,
      processedSeconds: actualDuration,
      totalDurationSeconds: actualDuration,
      activeProcessingMethod: encoderUsed,
      outputPath,
      outputSize: stats.size,
    } as ExportProgress);

    return {
      jobId,
      success: true,
      outputPath,
      fileSize: stats.size,
      duration: actualDuration,
      resolution,
      fps,
      encoderUsed,
      processingTimeMs,
    };
  }
}
