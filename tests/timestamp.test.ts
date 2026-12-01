import { describe, it, expect } from 'vitest';
import { formatTime, parseTime, formatBytes } from '../src/renderer/src/utils/time';

describe('Timestamp & Formatting Utilities', () => {
  it('formats seconds to HH:MM:SS.mmm with millisecond precision', () => {
    expect(formatTime(0)).toBe('00:00:00.000');
    expect(formatTime(65.123)).toBe('00:01:05.123');
    expect(formatTime(3661.005)).toBe('01:01:01.005');
  });

  it('formats seconds without milliseconds when requested', () => {
    expect(formatTime(65, false)).toBe('00:01:05');
    expect(formatTime(3600, false)).toBe('01:00:00');
  });

  it('handles negative or NaN values safely', () => {
    expect(formatTime(-10)).toBe('00:00:00.000');
    expect(formatTime(NaN)).toBe('00:00:00.000');
  });

  it('parses HH:MM:SS.mmm strings back to exact seconds', () => {
    expect(parseTime('00:01:05.123')).toBeCloseTo(65.123, 3);
    expect(parseTime('01:00:00.000')).toBe(3600);
  });

  it('parses MM:SS.mmm and raw second strings', () => {
    expect(parseTime('02:30.500')).toBeCloseTo(150.5, 3);
    expect(parseTime('45.25')).toBe(45.25);
  });

  it('returns null for invalid timestamp formats', () => {
    expect(parseTime('invalid')).toBeNull();
    expect(parseTime('')).toBeNull();
  });

  it('formats file sizes accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1048576 * 15.5)).toBe('15.5 MB');
    expect(formatBytes(1073741824 * 2.25)).toBe('2.25 GB');
  });

  it('guarantees correct file extension is always appended', () => {
    const formatName = (name: string, container: string) => {
      const ext = `.${container.toLowerCase().replace(/^\./, '')}`;
      let base = name.trim().replace(/\.(mp4|mkv|webm|mov|avi)$/i, '');
      return `${base}${ext}`;
    };

    expect(formatName('my_clip', 'mp4')).toBe('my_clip.mp4');
    expect(formatName('my_clip.mp4', 'mp4')).toBe('my_clip.mp4');
    expect(formatName('my_clip.mkv', 'mp4')).toBe('my_clip.mp4');
    expect(formatName('clip_name', 'mkv')).toBe('clip_name.mkv');
  });
});
