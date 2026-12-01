import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { TimelineThumbnail } from '../../../shared/types';

export class ThumbnailService {
  private cacheDir: string;

  constructor() {
    this.cacheDir = path.join(os.tmpdir(), 'yt-cutter-thumbnails');
    if (!fs.existsSync(this.cacheDir)) {
      try {
        fs.mkdirSync(this.cacheDir, { recursive: true });
      } catch (e) {
        console.error('Failed to create thumbnail cache dir:', e);
      }
    }
  }

  async generateThumbnails(
    sourceUrl: string,
    duration: number,
    count = 12
  ): Promise<TimelineThumbnail[]> {
    if (!sourceUrl || duration <= 0) return [];

    const thumbnails: TimelineThumbnail[] = [];
    const step = duration / Math.max(count, 1);
    const times: number[] = [];

    for (let i = 0; i < count; i++) {
      times.push(Math.min(i * step + 0.1, duration - 0.1));
    }

    // Process thumbnails asynchronously with concurrency limit of 3
    const queue = [...times];
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length > 0) {
        const time = queue.shift();
        if (time === undefined) break;
        try {
          const dataUrl = await this.extractSingleFrame(sourceUrl, time);
          if (dataUrl) {
            thumbnails.push({ time, dataUrl });
          }
        } catch (err) {
          // Continue with next frame if one fails
        }
      }
    });

    await Promise.all(workers);
    // Sort by time ascending
    return thumbnails.sort((a, b) => a.time - b.time);
  }

  private extractSingleFrame(sourceUrl: string, timeSeconds: number): Promise<string> {
    return new Promise((resolve) => {
      const args: string[] = [];
      if (/^https?:\/\//i.test(sourceUrl)) {
        args.push('-short_seek_size', '1');
      }
      args.push(
        '-ss', timeSeconds.toFixed(3),
        '-i', sourceUrl,
        '-vframes', '1',
        '-vf', 'scale=160:-1',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-q:v', '3',
        'pipe:1'
      );

      const child = spawn('ffmpeg', args);
      const chunks: Buffer[] = [];

      child.stdout.on('data', (d) => chunks.push(d));
      child.stderr.on('data', () => {});
      child.on('close', (code) => {
        if (code === 0 && chunks.length > 0) {
          const buffer = Buffer.concat(chunks);
          const base64 = buffer.toString('base64');
          resolve(`data:image/jpeg;base64,${base64}`);
        } else {
          resolve('');
        }
      });
      child.on('error', () => resolve(''));
    });
  }

  cleanCache(): void {
    try {
      if (fs.existsSync(this.cacheDir)) {
        fs.rmSync(this.cacheDir, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn('Failed to clean thumbnail cache:', err);
    }
  }
}
