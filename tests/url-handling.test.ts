import { describe, it, expect } from 'vitest';
import { YouTubeService } from '../src/main/services/youtube/youtube.service';

describe('YouTube URL Handling', () => {
  const service = new YouTubeService();

  it('correctly extracts video ID from standard watch URLs', () => {
    const url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
    expect(service.extractVideoId(url)).toBe('jNQXAC9IVRw');
  });

  it('correctly extracts video ID with extra query parameters', () => {
    const url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=42s&feature=shared';
    expect(service.extractVideoId(url)).toBe('jNQXAC9IVRw');
  });

  it('correctly extracts video ID from youtu.be short links', () => {
    const url = 'https://youtu.be/jNQXAC9IVRw';
    expect(service.extractVideoId(url)).toBe('jNQXAC9IVRw');
  });

  it('correctly extracts video ID from YouTube Shorts links', () => {
    const url = 'https://www.youtube.com/shorts/jNQXAC9IVRw';
    expect(service.extractVideoId(url)).toBe('jNQXAC9IVRw');
  });

  it('correctly extracts video ID from YouTube Live links', () => {
    const url = 'https://www.youtube.com/live/jNQXAC9IVRw';
    expect(service.extractVideoId(url)).toBe('jNQXAC9IVRw');
  });

  it('handles raw 11-character video IDs directly', () => {
    expect(service.extractVideoId('jNQXAC9IVRw')).toBe('jNQXAC9IVRw');
  });

  it('rejects invalid or non-YouTube URLs', () => {
    expect(service.extractVideoId('https://vimeo.com/123456')).toBeNull();
    expect(service.extractVideoId('https://google.com')).toBeNull();
    expect(service.extractVideoId('')).toBeNull();
    expect(service.extractVideoId('random-text-here')).toBeNull();
  });

  it('provides descriptive validation results', () => {
    const validResult = service.validateUrl('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    expect(validResult.valid).toBe(true);
    expect(validResult.videoId).toBe('jNQXAC9IVRw');

    const invalidResult = service.validateUrl('not-a-youtube-url');
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.error).toBeDefined();
  });
});
