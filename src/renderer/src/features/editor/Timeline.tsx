import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Clock,
  Scissors,
  Check,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime, parseTime } from '../../utils/time';

export const Timeline: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const {
    videoMetadata,
    currentTime,
    setCurrentTime,
    startTime,
    endTime,
    setStartTime,
    setEndTime,
    setClipBounds,
    timelineZoom,
    setTimelineZoom,
    thumbnails,
    isLoadingThumbnails,
    setIsPlaying,
    isPlaying,
  } = useAppStore();

  const duration = Math.max(videoMetadata?.duration || 60, 1);
  const clipDuration = Math.max(0, endTime - startTime);

  // Local text input states for manual typing
  const [startInput, setStartInput] = useState(formatTime(startTime));
  const [endInput, setEndInput] = useState(formatTime(endTime));

  useEffect(() => {
    setStartInput(formatTime(startTime));
  }, [startTime]);

  useEffect(() => {
    setEndInput(formatTime(endTime));
  }, [endTime]);

  // Dragging state: 'playhead' | 'start' | 'end' | null
  const [dragging, setDragging] = useState<'playhead' | 'start' | 'end' | null>(null);

  const getTimeFromMouseEvent = useCallback(
    (e: MouseEvent | React.MouseEvent): number => {
      if (!trackRef.current) return 0;
      const rect = trackRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const ratio = Math.max(0, Math.min(clickX / rect.width, 1));
      return ratio * duration;
    },
    [duration]
  );

  const handleMouseDownTrack = (e: React.MouseEvent) => {
    const time = getTimeFromMouseEvent(e);
    setCurrentTime(time);
    setDragging('playhead');
  };

  const handleMouseDownHandle = (
    e: React.MouseEvent,
    type: 'start' | 'end'
  ) => {
    e.stopPropagation();
    setDragging(type);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const time = getTimeFromMouseEvent(e);

      if (dragging === 'playhead') {
        setCurrentTime(time);
      } else if (dragging === 'start') {
        setStartTime(time);
      } else if (dragging === 'end') {
        setEndTime(time);
      }
    };

    const handleMouseUp = () => {
      if (dragging) setDragging(null);
    };

    if (dragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, getTimeFromMouseEvent, setCurrentTime, setStartTime, setEndTime]);

  // Handle keyboard shortcuts (Space: play/pause, I: mark in, O: mark out, Left/Right: seek)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in an input
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(!isPlaying);
      } else if (e.code === 'KeyI') {
        e.preventDefault();
        setStartTime(currentTime);
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        setEndTime(currentTime);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setCurrentTime(Math.max(0, currentTime - (e.shiftKey ? 5 : 1)));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setCurrentTime(Math.min(duration, currentTime + (e.shiftKey ? 5 : 1)));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentTime, duration, isPlaying, setIsPlaying, setCurrentTime, setStartTime, setEndTime]);

  const commitStartInput = () => {
    const parsed = parseTime(startInput);
    if (parsed !== null) {
      setStartTime(parsed);
    } else {
      setStartInput(formatTime(startTime));
    }
  };

  const commitEndInput = () => {
    const parsed = parseTime(endInput);
    if (parsed !== null) {
      setEndTime(parsed);
    } else {
      setEndInput(formatTime(endTime));
    }
  };

  const startPct = (startTime / duration) * 100;
  const endPct = (endTime / duration) * 100;
  const playheadPct = (currentTime / duration) * 100;

  return (
    <div className="h-44 bg-dark-900 border-t border-dark-800 flex flex-col justify-between p-4 select-none">
      {/* Timeline Header: Zoom & Quick shortcuts */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-brand-500" />
            <span>Timeline</span>
          </span>
          <span className="text-[10px] text-gray-400 font-mono bg-dark-800 px-2 py-0.5 rounded border border-dark-700">
            Clip Duration: <strong className="text-brand-400 font-bold">{formatTime(clipDuration)}</strong>
          </span>
          {isLoadingThumbnails && (
            <span className="text-[10px] text-amber-400 flex items-center gap-1 animate-pulse">
              Generating thumbnails...
            </span>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1 bg-dark-850 p-1 rounded-lg border border-dark-800">
          <button
            onClick={() => setTimelineZoom(timelineZoom - 1)}
            disabled={timelineZoom <= 1}
            className="p-1 text-gray-400 hover:text-white disabled:opacity-30 rounded hover:bg-dark-750 transition-colors cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono text-gray-300 px-1.5">{timelineZoom}x</span>
          <button
            onClick={() => setTimelineZoom(timelineZoom + 1)}
            disabled={timelineZoom >= 10}
            className="p-1 text-gray-400 hover:text-white disabled:opacity-30 rounded hover:bg-dark-750 transition-colors cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Timeline Track Container */}
      <div
        ref={containerRef}
        className="relative w-full overflow-x-auto overflow-y-hidden rounded-xl border border-dark-750 bg-dark-950 p-1"
      >
        <div
          ref={trackRef}
          onMouseDown={handleMouseDownTrack}
          style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
          className="relative h-16 rounded-lg cursor-pointer overflow-hidden bg-dark-900 border border-dark-800 select-none"
        >
          {/* Background Thumbnail Filmstrip */}
          {thumbnails.length > 0 ? (
            <div className="absolute inset-0 flex">
              {thumbnails.map((t, idx) => (
                <div key={idx} className="flex-1 h-full overflow-hidden border-r border-dark-950/60 opacity-60">
                  <img
                    src={t.dataUrl}
                    alt={`frame-${idx}`}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-dark-600 text-xs">
              <span className="font-mono text-[10px] text-gray-600">Filmstrip preview track</span>
            </div>
          )}

          {/* Unselected Darkened Regions */}
          <div
            className="absolute top-0 bottom-0 left-0 bg-black/70 pointer-events-none transition-all duration-75"
            style={{ width: `${startPct}%` }}
          />
          <div
            className="absolute top-0 bottom-0 right-0 bg-black/70 pointer-events-none transition-all duration-75"
            style={{ width: `${100 - endPct}%` }}
          />

          {/* Highlighted Selected Region */}
          <div
            className="absolute top-0 bottom-0 bg-brand-500/20 border-y-2 border-brand-500/80 pointer-events-none"
            style={{
              left: `${startPct}%`,
              width: `${Math.max(0, endPct - startPct)}%`,
            }}
          >
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-[10px] font-mono font-bold text-white bg-dark-950/80 px-2 py-0.5 rounded shadow border border-brand-500/40">
                {formatTime(clipDuration, false)}
              </span>
            </div>
          </div>

          {/* Draggable Start Handle */}
          <div
            style={{ left: `${startPct}%` }}
            onMouseDown={(e) => handleMouseDownHandle(e, 'start')}
            className="absolute top-0 bottom-0 w-3 -ml-1.5 bg-brand-500 hover:bg-brand-400 rounded cursor-ew-resize z-20 flex flex-col items-center justify-between shadow-lg shadow-black/80 transition-colors group"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-white mt-1" />
            <div className="w-0.5 h-5 bg-white/60" />
            <div className="w-1.5 h-1.5 rounded-full bg-white mb-1" />
          </div>

          {/* Draggable End Handle */}
          <div
            style={{ left: `${endPct}%` }}
            onMouseDown={(e) => handleMouseDownHandle(e, 'end')}
            className="absolute top-0 bottom-0 w-3 -ml-1.5 bg-rose-500 hover:bg-rose-400 rounded cursor-ew-resize z-20 flex flex-col items-center justify-between shadow-lg shadow-black/80 transition-colors group"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-white mt-1" />
            <div className="w-0.5 h-5 bg-white/60" />
            <div className="w-1.5 h-1.5 rounded-full bg-white mb-1" />
          </div>

          {/* Playhead Marker */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 z-30 pointer-events-none shadow-md shadow-cyan-500/50"
          >
            <div className="w-2.5 h-2.5 bg-cyan-400 rotate-45 -ml-1 -mt-1 shadow" />
          </div>
        </div>
      </div>

      {/* Method B: Precise Timestamp Input Controls */}
      <div className="flex items-center justify-between mt-2 pt-2 border-t border-dark-800 text-xs">
        {/* Start Timestamp Control */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
            Start (In):
          </span>
          <input
            type="text"
            value={startInput}
            onChange={(e) => setStartInput(e.target.value)}
            onBlur={commitStartInput}
            onKeyDown={(e) => e.key === 'Enter' && commitStartInput()}
            className="w-28 bg-dark-800 border border-dark-700 focus:border-brand-500 rounded px-2 py-1 text-xs font-mono text-white text-center"
            title="Press Enter to apply start time"
          />
          <button
            onClick={() => setStartTime(currentTime)}
            className="px-2 py-1 bg-dark-800 hover:bg-dark-700 border border-dark-700 text-gray-300 hover:text-white rounded text-[10px] font-medium transition-colors cursor-pointer"
            title="Set clip start to current playhead position [I]"
          >
            Set In (I)
          </button>
        </div>

        {/* Current Playhead Display */}
        <div className="flex items-center gap-2 bg-dark-850 px-3 py-1 rounded-lg border border-dark-800">
          <span className="text-[11px] text-gray-400">Playhead:</span>
          <span className="font-mono font-bold text-cyan-400 text-xs">
            {formatTime(currentTime)}
          </span>
        </div>

        {/* End Timestamp Control */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">
            End (Out):
          </span>
          <input
            type="text"
            value={endInput}
            onChange={(e) => setEndInput(e.target.value)}
            onBlur={commitEndInput}
            onKeyDown={(e) => e.key === 'Enter' && commitEndInput()}
            className="w-28 bg-dark-800 border border-dark-700 focus:border-rose-500 rounded px-2 py-1 text-xs font-mono text-white text-center"
            title="Press Enter to apply end time"
          />
          <button
            onClick={() => setEndTime(currentTime)}
            className="px-2 py-1 bg-dark-800 hover:bg-dark-700 border border-dark-700 text-gray-300 hover:text-white rounded text-[10px] font-medium transition-colors cursor-pointer"
            title="Set clip end to current playhead position [O]"
          >
            Set Out (O)
          </button>
        </div>
      </div>
    </div>
  );
};
