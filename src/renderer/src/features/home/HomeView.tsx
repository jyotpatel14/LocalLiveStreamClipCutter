import React, { useState } from 'react';
import {
  Link2,
  ArrowRight,
  Sparkles,
  Zap,
  ShieldCheck,
  Cpu,
  Clock,
  Play,
  FolderOpen,
  AlertCircle,
  FileVideo,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime, formatBytes } from '../../utils/time';

export const HomeView: React.FC = () => {
  const {
    inputUrl,
    setInputUrl,
    loadVideo,
    isLoadingVideo,
    videoError,
    history,
    setActiveTab,
  } = useAppStore();

  const [copiedNotification, setCopiedNotification] = useState(false);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setInputUrl(text.trim());
    } catch {}
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputUrl.trim()) {
      loadVideo(inputUrl.trim());
    }
  };

  const handleOpenExported = async (filePath: string) => {
    try {
      await window.electronAPI.openFile(filePath);
    } catch {}
  };

  const handleOpenFolder = async (filePath: string) => {
    try {
      await window.electronAPI.openFolder(filePath);
    } catch {}
  };

  return (
    <div className="flex-1 h-screen overflow-y-auto bg-dark-900 text-gray-100 flex flex-col justify-between">
      {/* Hero Container */}
      <div className="max-w-4xl mx-auto w-full px-8 py-12">
        {/* Title & Tagline */}
        <div className="text-center space-y-3 mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-500/10 border border-brand-500/20 text-brand-400 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Lossless & Frame-Accurate Video Clipper</span>
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight bg-gradient-to-r from-white via-gray-100 to-gray-400 bg-clip-text text-transparent">
            Cut Precise Clips from YouTube
          </h1>
          <p className="text-gray-400 text-sm max-w-xl mx-auto leading-relaxed">
            Extract exact clips from videos and livestream replays at original resolution and frame rate.
            Powered by local FFmpeg and NVIDIA / Intel / AMD hardware acceleration.
          </p>
        </div>

        {/* URL Input Form */}
        <form onSubmit={handleSubmit} className="relative mb-6">
          <div className="relative flex items-center bg-dark-850 border-2 border-dark-700/80 focus-within:border-brand-500 rounded-2xl p-2 transition-all shadow-xl shadow-black/40">
            <div className="pl-3 pr-2 text-gray-400">
              <Link2 className="w-5 h-5" />
            </div>
            <input
              type="text"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              placeholder="Paste YouTube video or livestream URL (e.g. https://www.youtube.com/watch?v=...)"
              className="flex-1 bg-transparent px-2 py-3 text-sm text-gray-100 placeholder-gray-500 focus:outline-none"
              disabled={isLoadingVideo}
            />
            {inputUrl ? (
              <button
                type="button"
                onClick={() => setInputUrl('')}
                className="px-2.5 py-1 text-xs text-gray-400 hover:text-gray-200 transition-colors mr-1"
              >
                Clear
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePaste}
                className="px-3 py-1.5 text-xs font-medium text-gray-300 hover:text-white bg-dark-750 hover:bg-dark-700 rounded-lg transition-colors mr-2 border border-dark-600"
              >
                Paste
              </button>
            )}
            <button
              type="submit"
              disabled={isLoadingVideo || !inputUrl.trim()}
              className="flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 disabled:opacity-50 disabled:pointer-events-none text-white text-xs font-semibold tracking-wide shadow-md shadow-brand-600/30 transition-all cursor-pointer"
            >
              {isLoadingVideo ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  <span>Inspecting...</span>
                </>
              ) : (
                <>
                  <span>Load Video</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>

          {/* Error Message */}
          {videoError && (
            <div className="mt-4 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 flex items-start gap-3 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-rose-200">Unable to load video</p>
                <p className="mt-0.5">{videoError}</p>
              </div>
            </div>
          )}
        </form>

        {/* Feature Cards Grid */}
        <div className="grid grid-cols-3 gap-4 mb-10">
          <div className="p-4 rounded-xl bg-dark-850/60 border border-dark-800">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mb-3">
              <Zap className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-semibold text-gray-200 mb-1">Lossless Stream Copy</h3>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Cuts at keyframes instantly with zero re-encoding and zero generational quality degradation.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-dark-850/60 border border-dark-800">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 mb-3">
              <Cpu className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-semibold text-gray-200 mb-1">Hardware Accelerated</h3>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Frame-accurate cuts rendered with NVIDIA NVENC, Intel Quick Sync, and AMD AMF encoders.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-dark-850/60 border border-dark-800">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mb-3">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-semibold text-gray-200 mb-1">Local Processing Only</h3>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Only the clip you select is downloaded and saved. Zero cloud dependencies, zero account logins.
            </p>
          </div>
        </div>

        {/* Recently Exported Clips */}
        {history.length > 0 && (
          <div className="mt-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-brand-500" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                  Recently Exported Clips
                </h2>
              </div>
              <button
                onClick={() => setActiveTab('history')}
                className="text-xs text-brand-400 hover:text-brand-300 font-medium"
              >
                View all ({history.length})
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {history.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-dark-850/80 border border-dark-800 hover:border-dark-700 rounded-xl flex items-center justify-between group transition-all"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div className="w-10 h-10 rounded-lg bg-dark-750 flex items-center justify-center shrink-0 border border-dark-700 text-gray-400 group-hover:text-brand-400 transition-colors">
                      <FileVideo className="w-5 h-5" />
                    </div>
                    <div className="overflow-hidden">
                      <h4 className="text-xs font-medium text-gray-200 truncate">{item.title}</h4>
                      <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                        <span className="font-mono text-brand-400">{formatTime(item.duration, false)}</span>
                        <span>•</span>
                        <span>{item.resolution}</span>
                        <span>•</span>
                        <span>{formatBytes(item.fileSize)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                    <button
                      title="Play file"
                      onClick={() => handleOpenExported(item.filePath)}
                      className="p-1.5 hover:bg-dark-700 text-gray-300 hover:text-white rounded-lg transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Open folder"
                      onClick={() => handleOpenFolder(item.filePath)}
                      className="p-1.5 hover:bg-dark-700 text-gray-300 hover:text-white rounded-lg transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Info */}
      <footer className="py-4 px-8 border-t border-dark-800/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-gray-400 bg-dark-950/40">
        <span>Extracts only the selected clip locally. Respects copyright, terms of service, and access controls.</span>
        <span className="text-gray-400 shrink-0">
          <span className="text-brand-400 font-semibold">v1.0.0</span> • Developed by{' '}
          <span className="text-gray-200 font-semibold">Jyot Patel</span> in India
        </span>
      </footer>
    </div>
  );
};
