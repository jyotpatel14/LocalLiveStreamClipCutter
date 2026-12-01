import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { VideoMetadata, VideoFormat } from '../../../shared/types';
import { YOUTUBE_URL_REGEX } from '../../../shared/constants';

export class YouTubeService {
  private ytdlpPath: string;

  constructor() {
    // Check local bin folder first, fallback to system PATH
    const localBin = path.resolve(__dirname, '../../../../bin/yt-dlp.exe');
    const appBin = path.resolve(process.resourcesPath || '', 'bin/yt-dlp.exe');
    const localBinDev = path.resolve(process.cwd(), 'bin/yt-dlp.exe');

    if (fs.existsSync(localBinDev)) {
      this.ytdlpPath = localBinDev;
    } else if (fs.existsSync(localBin)) {
      this.ytdlpPath = localBin;
    } else if (fs.existsSync(appBin)) {
      this.ytdlpPath = appBin;
    } else {
      this.ytdlpPath = 'yt-dlp';
    }
  }

  getYtDlpPath(): string {
    return this.ytdlpPath;
  }

  extractVideoId(url: string): string | null {
    if (!url) return null;
    const match = url.trim().match(YOUTUBE_URL_REGEX);
    if (match && match[5]) {
      return match[5];
    }
    // Also support raw 11-char ID
    if (/^[\w-]{11}$/.test(url.trim())) {
      return url.trim();
    }
    return null;
  }

  validateUrl(url: string): { valid: boolean; videoId?: string; error?: string } {
    const videoId = this.extractVideoId(url);
    if (!videoId) {
      return {
        valid: false,
        error: 'Invalid YouTube URL. Please provide a standard YouTube video, livestream, or Shorts link.',
      };
    }
    return { valid: true, videoId };
  }

  async inspectVideo(url: string): Promise<VideoMetadata> {
    const { valid, videoId, error } = this.validateUrl(url);
    if (!valid || !videoId) {
      throw new Error(error || 'Invalid YouTube URL');
    }

    const cleanUrl = `https://www.youtube.com/watch?v= ${videoId}`.replace(' ', '');

    return new Promise((resolve, reject) => {
      const args = [
        '--dump-single-json',
        '--js-runtimes', 'node',
        '--no-warnings',
        '--no-playlist',
        '--skip-download',
        cleanUrl,
      ];

      const child = spawn(this.ytdlpPath, args);
      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        if (code !== 0) {
          const errLower = stderr.toLowerCase();
          if (errLower.includes('private video') || errLower.includes('sign in')) {
            return reject(new Error('This video is private or restricted. Access is not permitted.'));
          }
          if (errLower.includes('drm') || errLower.includes('copyright')) {
            return reject(new Error('This media contains DRM protections or copyright restrictions.'));
          }
          if (errLower.includes('video unavailable') || errLower.includes('does not exist')) {
            return reject(new Error('This video is unavailable or has been removed.'));
          }
          return reject(new Error(`Failed to inspect video: ${stderr || 'Unknown yt-dlp error'}`));
        }

        try {
          const data = JSON.parse(stdout);
          const metadata = this.parseMetadata(data, cleanUrl);
          resolve(metadata);
        } catch (parseErr: any) {
          reject(new Error(`Failed to parse video metadata: ${parseErr.message}`));
        }
      });

      child.on('error', (err) => {
        reject(new Error(`Failed to start yt-dlp: ${err.message}`));
      });
    });
  }

  private parseMetadata(raw: any, fallbackUrl: string): VideoMetadata {
    const id = raw.id;
    const title = raw.title || 'Untitled Video';
    const channel = raw.uploader || raw.channel || 'Unknown Channel';
    const channelUrl = raw.uploader_url || raw.channel_url;
    const thumbnail =
      raw.thumbnail ||
      (raw.thumbnails && raw.thumbnails.length > 0
        ? raw.thumbnails[raw.thumbnails.length - 1].url
        : `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`);

    const isLive = Boolean(raw.is_live);
    const isCompletedLive = Boolean(raw.was_live);
    const hasDvr = isLive ? Boolean(raw.live_status === 'is_live' && raw.formats?.some((f: any) => f.manifest_url)) : true;
    const duration = raw.duration || 0;

    const rawFormats = Array.isArray(raw.formats) ? raw.formats : [];
    const formats: VideoFormat[] = [];
    const resolutionsSet = new Set<string>();
    const fpsSet = new Set<number>();
    const vcodecsSet = new Set<string>();
    const acodecsSet = new Set<string>();

    for (const f of rawFormats) {
      const hasVideo = f.vcodec && f.vcodec !== 'none';
      const hasAudio = f.acodec && f.acodec !== 'none';
      const width = f.width || 0;
      const height = f.height || 0;
      const resolution = height > 0 ? `${height}p` : f.format_note || 'unknown';

      if (hasVideo && height > 0) {
        resolutionsSet.add(resolution);
        if (f.fps) fpsSet.add(Math.round(f.fps));
        if (f.vcodec) vcodecsSet.add(f.vcodec.split('.')[0]);
      }
      if (hasAudio && f.acodec) {
        acodecsSet.add(f.acodec.split('.')[0]);
      }

      formats.push({
        formatId: String(f.format_id),
        ext: f.ext || 'mp4',
        resolution,
        width,
        height,
        fps: f.fps ? Math.round(f.fps) : 30,
        vcodec: f.vcodec || 'none',
        acodec: f.acodec || 'none',
        filesizeApprox: f.filesize || f.filesize_approx,
        tbr: f.tbr,
        vbr: f.vbr,
        abr: f.abr,
        hasVideo,
        hasAudio,
        protocol: f.protocol,
        url: f.url,
      });
    }

    // Sort resolutions descending (e.g. 2160p, 1440p, 1080p, 720p, 480p, 360p)
    const sortedResolutions = Array.from(resolutionsSet).sort((a, b) => {
      const numA = parseInt(a, 10) || 0;
      const numB = parseInt(b, 10) || 0;
      return numB - numA;
    });

    const sortedFps = Array.from(fpsSet).sort((a, b) => b - a);

    // Pick best preview format that has both audio and video for HTML5 video tag preview (or highest 720p/1080p mp4)
    let previewUrl = '';
    const combinedFormats = formats.filter(
      (f) => f.hasVideo && f.hasAudio && f.ext === 'mp4' && f.url
    );
    if (combinedFormats.length > 0) {
      // Pick best combined format up to 720p/1080p for smooth local UI playback
      const sorted = [...combinedFormats].sort((a, b) => b.height - a.height);
      previewUrl = sorted[0].url || '';
    } else {
      // Pick format with video url
      const videoFormats = formats.filter((f) => f.hasVideo && f.url);
      if (videoFormats.length > 0) {
        previewUrl = videoFormats[0].url || '';
      }
    }

    return {
      id,
      url: fallbackUrl,
      title,
      channel,
      channelUrl,
      thumbnail,
      duration,
      isLive,
      isCompletedLive,
      hasDvr,
      dvrWindowSeconds: isLive ? (raw.duration || 14400) : undefined, // default 4h window for DVR if live
      resolutions: sortedResolutions.length > 0 ? sortedResolutions : ['1080p'],
      frameRates: sortedFps.length > 0 ? sortedFps : [30],
      videoCodecs: Array.from(vcodecsSet),
      audioCodecs: Array.from(acodecsSet),
      formats,
      previewUrl,
      webpageUrl: raw.webpage_url || fallbackUrl,
    };
  }

  async getDirectStreamUrls(url: string, formatId?: string): Promise<{ videoUrl: string; audioUrl?: string }> {
    let formatSpec = 'bestvideo+bestaudio/best';
    if (formatId) {
      if (formatId === 'bestaudio' || formatId.includes('+')) {
        formatSpec = formatId;
      } else {
        formatSpec = `${formatId}+bestaudio/bestvideo+bestaudio/best`;
      }
    }

    return new Promise((resolve, reject) => {
      const args = [
        '--no-playlist',
        '--js-runtimes', 'node',
        '-g',
        '-f',
        formatSpec,
        url,
      ];

      const child = spawn(this.ytdlpPath, args);
      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (d) => (stdout += d.toString()));
      child.stderr.on('data', (d) => (stderr += d.toString()));

      child.on('close', (code) => {
        const lines = stdout.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (code === 0 && lines.length >= 2) {
          return resolve({ videoUrl: lines[0], audioUrl: lines[1] });
        }
        if (code === 0 && formatId === 'bestaudio' && lines.length >= 1) {
          return resolve({ videoUrl: lines[0], audioUrl: lines[0] });
        }

        // If only 1 URL was returned or code != 0, fetch video and audio URLs individually to guarantee both
        const childVideo = spawn(this.ytdlpPath, [
          '--no-playlist',
          '--js-runtimes', 'node',
          '-g',
          '-f',
          formatId && formatId !== 'bestaudio' ? `${formatId}/bestvideo/best` : 'bestvideo/best',
          url,
        ]);
        let vidOut = '';
        let vidErr = '';
        childVideo.stdout.on('data', (d) => (vidOut += d.toString()));
        childVideo.stderr.on('data', (d) => (vidErr += d.toString()));
        childVideo.on('close', (vCode) => {
          const vLines = vidOut.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
          const finalVidUrl = vLines.length > 0 ? vLines[0] : (lines.length > 0 ? lines[0] : '');

          const childAud = spawn(this.ytdlpPath, [
            '--no-playlist',
            '--js-runtimes', 'node',
            '-g',
            '-f',
            'bestaudio[ext=m4a]/bestaudio/best',
            url,
          ]);
          let audOut = '';
          let audErr = '';
          childAud.stdout.on('data', (d) => (audOut += d.toString()));
          childAud.stderr.on('data', (d) => (audErr += d.toString()));
          childAud.on('close', (aCode) => {
            const aLines = audOut.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
            const finalAudUrl = aLines.length > 0 && aLines[0] !== finalVidUrl ? aLines[0] : undefined;

            if (finalVidUrl) {
              resolve({ videoUrl: finalVidUrl, audioUrl: finalAudUrl });
            } else {
              reject(new Error(`Failed to obtain stream URLs: ${stderr || vidErr || audErr}`));
            }
          });
          childAud.on('error', () => {
            if (finalVidUrl) resolve({ videoUrl: finalVidUrl });
            else reject(new Error(`Failed to obtain stream URLs: ${stderr || vidErr}`));
          });
        });
        childVideo.on('error', (err) => reject(err));
      });

      child.on('error', (err) => {
        reject(new Error(`Failed to start yt-dlp: ${err.message}`));
      });
    });
  }
}
