import React, { useRef, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Repeat,
  Scissors,
  FastForward,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime } from '../../utils/time';

export const VideoPlayer: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);

  const {
    streamUrl,
    videoMetadata,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    playbackRate,
    setPlaybackRate,
    volume,
    setVolume,
    isMuted,
    setIsMuted,
    loopRegion,
    setLoopRegion,
    playRegionOnly,
    setPlayRegionOnly,
    startTime,
    endTime,
  } = useAppStore();

  const fps = videoMetadata?.frameRates[0] || 30;
  const frameDuration = 1 / fps;

  // Sync play/pause with state
  useEffect(() => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.play().catch(() => setIsPlaying(false));
    } else {
      videoRef.current.pause();
    }
  }, [isPlaying]);

  // Sync volume / mute / playback rate
  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.playbackRate = playbackRate;
    videoRef.current.volume = volume;
    videoRef.current.muted = isMuted;
  }, [playbackRate, volume, isMuted]);

  // Handle time update and clip looping/region constraint
  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const time = videoRef.current.currentTime;
    setCurrentTime(time);

    // If loopRegion is enabled and we passed endTime
    if (loopRegion && time >= endTime) {
      videoRef.current.currentTime = startTime;
      setCurrentTime(startTime);
    } else if (playRegionOnly && time >= endTime) {
      videoRef.current.pause();
      setIsPlaying(false);
      videoRef.current.currentTime = startTime;
      setCurrentTime(startTime);
    }
  };

  const togglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  const handleSeek = (newTime: number) => {
    const total = videoMetadata?.duration || 1000;
    const target = Math.max(0, Math.min(newTime, total));
    setCurrentTime(target);
    if (videoRef.current) {
      videoRef.current.currentTime = target;
    }
  };

  const stepFrame = (frames: number) => {
    handleSeek(currentTime + frames * frameDuration);
  };

  const jumpToStart = () => {
    handleSeek(startTime);
  };

  const jumpToEnd = () => {
    handleSeek(endTime);
  };

  const toggleFullscreen = () => {
    if (videoRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        videoRef.current.requestFullscreen().catch(() => {});
      }
    }
  };

  const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

  return (
    <div className="flex-1 flex flex-col bg-dark-950 overflow-hidden relative select-none">
      {/* Video Viewport */}
      <div className="flex-1 relative flex items-center justify-center bg-black/60 overflow-hidden">
        {streamUrl ? (
          <video
            ref={videoRef}
            src={streamUrl}
            poster={videoMetadata?.thumbnail}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => setIsPlaying(false)}
            onClick={togglePlay}
            className="max-h-full max-w-full object-contain cursor-pointer"
          />
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            {videoMetadata?.thumbnail && (
              <img
                src={videoMetadata.thumbnail}
                alt="Video Thumbnail"
                className="max-h-full max-w-full object-contain opacity-50 blur-sm"
              />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 text-center p-6">
              <p className="text-gray-300 text-sm font-semibold mb-2">Video Preview Ready</p>
              <p className="text-gray-500 text-xs max-w-md">
                Timeline and clip boundaries are interactive. You can select exact start and end markers below.
              </p>
            </div>
          </div>
        )}

        {/* Selected Region Indicator Overlay */}
        <div className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-dark-900/80 backdrop-blur border border-dark-700/80 text-xs">
          <span className="w-2 h-2 rounded-full bg-brand-500" />
          <span className="font-mono text-gray-200">
            {formatTime(currentTime)}
          </span>
          <span className="text-gray-500">/</span>
          <span className="font-mono text-gray-400">
            {formatTime(videoMetadata?.duration || 0)}
          </span>
        </div>

        {/* DVR / Live Indicator if applicable */}
        {videoMetadata?.isLive && (
          <div className="absolute top-4 right-4 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-950/80 border border-rose-500/40 text-rose-300 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
            <span>{videoMetadata.hasDvr ? 'DVR Live Stream' : 'Live (No DVR)'}</span>
          </div>
        )}
      </div>

      {/* Primary Playback Control Bar */}
      <div className="h-14 bg-dark-900 border-t border-dark-800 flex items-center justify-between px-6 z-10">
        {/* Left: Jump to bounds & Frame stepping */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={jumpToStart}
            title="Jump to Clip Start"
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 transition-colors text-xs font-medium flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-brand-500 rotate-90" />
            <span className="hidden sm:inline">Start</span>
          </button>

          <button
            onClick={() => stepFrame(-1)}
            title="Step Back 1 Frame"
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Play/Pause Button */}
          <button
            onClick={togglePlay}
            className="w-10 h-10 rounded-full bg-brand-600 hover:bg-brand-500 text-white flex items-center justify-center shadow-lg shadow-brand-600/30 transition-transform active:scale-95 cursor-pointer mx-1"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
          </button>

          <button
            onClick={() => stepFrame(1)}
            title="Step Forward 1 Frame"
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            onClick={jumpToEnd}
            title="Jump to Clip End"
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 transition-colors text-xs font-medium flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-rose-500 -rotate-90" />
            <span className="hidden sm:inline">End</span>
          </button>
        </div>

        {/* Center: Timestamp info & Loop toggles */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLoopRegion(!loopRegion)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              loopRegion
                ? 'bg-brand-500/20 text-brand-400 border border-brand-500/30'
                : 'text-gray-400 hover:text-gray-200 hover:bg-dark-800'
            }`}
            title="Loop selected clip region"
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>Loop Selection</span>
          </button>

          <button
            onClick={() => setPlayRegionOnly(!playRegionOnly)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              playRegionOnly
                ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                : 'text-gray-400 hover:text-gray-200 hover:bg-dark-800'
            }`}
            title="Play only selected region then stop"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>Clip Only</span>
          </button>
        </div>

        {/* Right: Speed, Volume, Fullscreen */}
        <div className="flex items-center gap-3">
          {/* Playback speed selector */}
          <select
            value={playbackRate}
            onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
            className="bg-dark-800 text-gray-300 text-xs px-2.5 py-1.5 rounded-lg border border-dark-700 focus:outline-none focus:border-brand-500 cursor-pointer"
          >
            {speeds.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>

          {/* Volume slider */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMuted(!isMuted)}
              className="text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                setVolume(parseFloat(e.target.value));
                if (isMuted) setIsMuted(false);
              }}
              className="w-16 accent-brand-500 h-1 bg-dark-700 rounded-lg cursor-pointer"
            />
          </div>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            title="Fullscreen"
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-dark-800 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
