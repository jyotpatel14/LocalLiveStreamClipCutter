import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Info, Scissors, Plus, Tv } from 'lucide-react';
import { formatTime, parseTime } from '../../utils/time';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface Props {
  videoId: string;
  videoUrl: string;
  startTime: number;
  endTime: number;
  seekNonce?: number;
  onChangeBounds: (start: number, end: number) => void;
  onAddToExportQueue: () => void;
  onOpenInManualEditor: () => void;
}

export const YouTubeIframePlayer: React.FC<Props> = ({
  videoId,
  videoUrl,
  startTime,
  endTime,
  seekNonce,
  onChangeBounds,
  onAddToExportQueue,
  onOpenInManualEditor,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const fallbackVideoRef = useRef<HTMLVideoElement>(null);
  const [apiReady, setApiReady] = useState(Boolean(window.YT?.Player));
  const [startText, setStartText] = useState(formatTime(startTime, false));
  const [endText, setEndText] = useState(formatTime(endTime, false));
  const [currentSec, setCurrentSec] = useState(startTime);

  // Direct HTML5 stream fallback if YouTube IFrame returns Error 153 / embed disabled
  const [useDirectFallback, setUseDirectFallback] = useState(false);
  const [directStreamUrl, setDirectStreamUrl] = useState<string | null>(null);
  const [directLoading, setDirectLoading] = useState(false);
  const [iframeErrorCode, setIframeErrorCode] = useState<number | null>(null);

  useEffect(() => {
    setStartText(formatTime(startTime, false));
    setEndText(formatTime(endTime, false));
  }, [startTime, endTime]);

  useEffect(() => {
    setUseDirectFallback(false);
    setDirectStreamUrl(null);
    setIframeErrorCode(null);
  }, [videoId]);

  const activateDirectFallback = async () => {
    setUseDirectFallback(true);
    if (directStreamUrl || !videoUrl || videoId.startsWith('local_')) return;
    setDirectLoading(true);
    try {
      const res = await window.electronAPI.getStreamUrls(videoUrl);
      if (res?.videoUrl) {
        setDirectStreamUrl(res.videoUrl);
      }
    } catch {
      // Keep UI message if stream lookup fails
    } finally {
      setDirectLoading(false);
    }
  };

  // Load official YouTube IFrame Player API script once
  useEffect(() => {
    if (window.YT?.Player) {
      setApiReady(true);
      return;
    }
    const existing = document.getElementById('yt-iframe-api-script');
    if (!existing) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api-script';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.body.appendChild(tag);
    }
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      setApiReady(true);
    };
  }, []);

  // Initialize / update YouTube IFrame Player when videoId changes
  useEffect(() => {
    if (useDirectFallback || !apiReady || !containerRef.current || !videoId || videoId.startsWith('local_')) {
      return;
    }

    if (playerRef.current) {
      try {
        playerRef.current.destroy();
      } catch {}
      playerRef.current = null;
    }

    const mountEl = document.createElement('div');
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(mountEl);

    const originParam = window.location.protocol.startsWith('http')
      ? window.location.origin
      : 'https://www.youtube.com';

    playerRef.current = new window.YT.Player(mountEl, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 0,
        rel: 0,
        modestbranding: 1,
        enablejsapi: 1,
        origin: originParam,
        start: Math.floor(startTime),
      },
      events: {
        onReady: (e: any) => {
          setIframeErrorCode(null);
          e.target.seekTo(startTime, true);
        },
        onError: (e: any) => {
          const code = Number(e?.data || 0);
          setIframeErrorCode(code);
          // Automatically fall back to direct stream playback on embed config errors (e.g. 153 / 150 / 101)
          if ([101, 150, 153].includes(code)) {
            activateDirectFallback();
          }
        },
      },
    });

    return () => {
      try {
        playerRef.current?.destroy();
      } catch {}
      playerRef.current = null;
    };
  }, [apiReady, videoId, useDirectFallback]);

  // Seek active player when candidate or transcript timestamp changes
  useEffect(() => {
    if (useDirectFallback && fallbackVideoRef.current) {
      try {
        fallbackVideoRef.current.currentTime = startTime;
      } catch {}
      return;
    }
    if (playerRef.current?.seekTo) {
      try {
        playerRef.current.seekTo(startTime, true);
      } catch {}
    }
  }, [startTime, seekNonce, useDirectFallback]);

  // Poll YouTube IFrame playhead to stop cleanly at proposed endTime
  useEffect(() => {
    if (useDirectFallback) return;
    const timer = setInterval(() => {
      if (playerRef.current?.getCurrentTime) {
        try {
          const t = Number(playerRef.current.getCurrentTime());
          if (!Number.isNaN(t)) {
            setCurrentSec(t);
            const state = playerRef.current.getPlayerState?.();
            if (state === 1 && t >= endTime) {
              playerRef.current.pauseVideo();
            }
          }
        } catch {}
      }
    }, 300);
    return () => clearInterval(timer);
  }, [endTime, useDirectFallback]);

  const replaySegment = () => {
    if (useDirectFallback && fallbackVideoRef.current) {
      fallbackVideoRef.current.currentTime = startTime;
      fallbackVideoRef.current.play().catch(() => {});
      return;
    }
    if (playerRef.current?.seekTo) {
      playerRef.current.seekTo(startTime, true);
      playerRef.current.playVideo();
    }
  };

  const commitBounds = () => {
    const s = parseTime(startText);
    const e = parseTime(endText);
    if (s !== null && e !== null && e > s) {
      onChangeBounds(s, e);
    }
  };

  const timestampedUrl = `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(startTime)}s`;

  return (
    <div className="bg-dark-850 border border-dark-800 rounded-2xl overflow-hidden flex flex-col">
      {/* Mode Switch Header */}
      {!videoId.startsWith('local_') && (
        <div className="px-4 py-2 bg-dark-900/70 border-b border-dark-800 flex items-center justify-between text-[11px]">
          <span className="text-gray-400 flex items-center gap-1.5">
            <Tv className="w-3.5 h-3.5 text-brand-400" />
            <span>
              {useDirectFallback
                ? iframeErrorCode
                  ? `Direct Stream Fallback (IFrame Error ${iframeErrorCode} bypassed)`
                  : 'Direct Stream Player'
                : 'YouTube IFrame Player'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => (useDirectFallback ? setUseDirectFallback(false) : activateDirectFallback())}
            className="text-[10px] px-2 py-0.5 rounded bg-dark-800 hover:bg-dark-700 border border-dark-700 text-cyan-400 cursor-pointer"
          >
            {useDirectFallback ? 'Try YouTube IFrame' : 'Use Direct Stream Fallback'}
          </button>
        </div>
      )}

      {/* Player Viewport */}
      <div className="aspect-video w-full bg-black relative">
        {videoId.startsWith('local_') ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 text-xs p-6 text-center">
            <p className="font-semibold text-gray-200 mb-1">Local Recording Source</p>
            <p>YouTube IFrame preview is only active for YouTube URLs. Use Open in Manual Clipper or Export Queue.</p>
          </div>
        ) : useDirectFallback ? (
          directLoading ? (
            <div className="w-full h-full flex items-center justify-center text-xs text-gray-300">
              Loading direct stream fallback...
            </div>
          ) : directStreamUrl ? (
            <video
              ref={fallbackVideoRef}
              src={directStreamUrl}
              controls
              onLoadedMetadata={() => {
                if (fallbackVideoRef.current) {
                  fallbackVideoRef.current.currentTime = startTime;
                }
              }}
              onTimeUpdate={() => {
                if (!fallbackVideoRef.current) return;
                const t = fallbackVideoRef.current.currentTime;
                setCurrentSec(t);
                if (!fallbackVideoRef.current.paused && t >= endTime) {
                  fallbackVideoRef.current.pause();
                }
              }}
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-xs text-gray-400 p-4 text-center">
              <p className="text-gray-200 font-semibold mb-1">Direct stream fallback unavailable</p>
              <p>Use Open in Manual Clipper or Export Queue to extract this segment locally.</p>
            </div>
          )
        ) : (
          <div ref={containerRef} className="w-full h-full" />
        )}
      </div>

      {/* Segment Boundary & Replay Controls */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={replaySegment}
              className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Replay Segment</span>
            </button>
            <span className="font-mono text-[11px] text-cyan-400">
              Playhead: {formatTime(currentSec, false)}
            </span>
          </div>
          <span className="font-mono text-[11px] text-gray-400">
            Duration: <strong className="text-white">{Math.round(endTime - startTime)}s</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <label className="text-[10px] uppercase text-gray-400 block mb-1">
              Start Timestamp
            </label>
            <div className="flex gap-1">
              <input
                type="text"
                value={startText}
                onChange={(e) => setStartText(e.target.value)}
                onBlur={commitBounds}
                onKeyDown={(e) => e.key === 'Enter' && commitBounds()}
                className="flex-1 bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1.5 font-mono text-white text-xs"
              />
              <button
                onClick={() => onChangeBounds(Math.max(0, startTime - 5), endTime)}
                className="px-2 bg-dark-800 hover:bg-dark-700 rounded-lg text-[10px] text-gray-300 cursor-pointer"
                title="Extend start 5s earlier"
              >
                -5s
              </button>
              <button
                onClick={() => onChangeBounds(Math.min(endTime - 2, startTime + 5), endTime)}
                className="px-2 bg-dark-800 hover:bg-dark-700 rounded-lg text-[10px] text-gray-300 cursor-pointer"
                title="Trim start 5s later"
              >
                +5s
              </button>
            </div>
          </div>

          <div>
            <label className="text-[10px] uppercase text-gray-400 block mb-1">
              End Timestamp
            </label>
            <div className="flex gap-1">
              <input
                type="text"
                value={endText}
                onChange={(e) => setEndText(e.target.value)}
                onBlur={commitBounds}
                onKeyDown={(e) => e.key === 'Enter' && commitBounds()}
                className="flex-1 bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1.5 font-mono text-white text-xs"
              />
              <button
                onClick={() => onChangeBounds(startTime, Math.max(startTime + 2, endTime - 5))}
                className="px-2 bg-dark-800 hover:bg-dark-700 rounded-lg text-[10px] text-gray-300 cursor-pointer"
                title="Trim end 5s earlier"
              >
                -5s
              </button>
              <button
                onClick={() => onChangeBounds(startTime, endTime + 5)}
                className="px-2 bg-dark-800 hover:bg-dark-700 rounded-lg text-[10px] text-gray-300 cursor-pointer"
                title="Extend end 5s later"
              >
                +5s
              </button>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            onClick={onAddToExportQueue}
            className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add to Export Queue</span>
          </button>
          <button
            onClick={onOpenInManualEditor}
            className="py-2.5 px-3 rounded-xl bg-dark-800 hover:bg-dark-750 border border-dark-700 text-gray-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
            <span>Open in Manual Clipper</span>
          </button>
        </div>

        {/* Explicit Timestamped URL vs Native Clip vs Independent Export notice */}
        <div className="p-2.5 rounded-xl bg-dark-900 border border-dark-800 text-[10px] text-gray-400 flex items-start gap-2">
          <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p>
              <strong>Preview URL:</strong>{' '}
              <span className="font-mono text-gray-300">{timestampedUrl}</span> — standard timestamped
              YouTube link (does <em>not</em> create a native YouTube Clip). Adding to Export Queue
              creates an independently exported local video clip using the existing clipping engine.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
