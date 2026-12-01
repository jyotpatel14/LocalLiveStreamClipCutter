import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export type ProbeResult = {
  format: {
    filename: string;
    duration: number;
    size: number;
    bitrate: number;
    formatName: string;
  };
  videoStream?: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    aspectRatio: string;
    bitrate?: number;
    pixFmt?: string;
  };
  audioStream?: {
    codec: string;
    sampleRate: number;
    channels: number;
    bitrate?: number;
  };
};

export class FFprobeService {
  async probe(input: string): Promise<ProbeResult> {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      input,
    ];

    try {
      const { stdout } = await execFileAsync('ffprobe', args);
      const data = JSON.parse(stdout);

      const format = {
        filename: data.format?.filename || input,
        duration: parseFloat(data.format?.duration || '0'),
        size: parseInt(data.format?.size || '0', 10),
        bitrate: parseInt(data.format?.bit_rate || '0', 10),
        formatName: data.format?.format_name || 'unknown',
      };

      let videoStream: ProbeResult['videoStream'];
      let audioStream: ProbeResult['audioStream'];

      if (Array.isArray(data.streams)) {
        for (const s of data.streams) {
          if (s.codec_type === 'video' && !videoStream) {
            let fps = 30;
            if (s.avg_frame_rate && s.avg_frame_rate !== '0/0') {
              const [num, den] = s.avg_frame_rate.split('/').map(Number);
              if (den && den > 0) fps = Math.round((num / den) * 100) / 100;
            } else if (s.r_frame_rate && s.r_frame_rate !== '0/0') {
              const [num, den] = s.r_frame_rate.split('/').map(Number);
              if (den && den > 0) fps = Math.round((num / den) * 100) / 100;
            }

            videoStream = {
              codec: s.codec_name,
              width: s.width || 0,
              height: s.height || 0,
              fps,
              aspectRatio: s.display_aspect_ratio || `${s.width}:${s.height}`,
              bitrate: s.bit_rate ? parseInt(s.bit_rate, 10) : undefined,
              pixFmt: s.pix_fmt,
            };
          } else if (s.codec_type === 'audio' && !audioStream) {
            audioStream = {
              codec: s.codec_name,
              sampleRate: s.sample_rate ? parseInt(s.sample_rate, 10) : 48000,
              channels: s.channels || 2,
              bitrate: s.bit_rate ? parseInt(s.bit_rate, 10) : undefined,
            };
          }
        }
      }

      return { format, videoStream, audioStream };
    } catch (err: any) {
      throw new Error(`FFprobe failed: ${err.message}`);
    }
  }
}
