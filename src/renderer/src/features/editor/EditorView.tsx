import React from 'react';
import { ArrowLeft, Download, Film, ExternalLink } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { VideoPlayer } from './VideoPlayer';
import { Timeline } from './Timeline';
import { RightPanel } from './RightPanel';
import { ExportModal } from '../export/ExportModal';

export const EditorView: React.FC = () => {
  const { videoMetadata, setActiveTab, resetVideo, setIsExportModalOpen } = useAppStore();

  if (!videoMetadata) {
    return (
      <div className="flex-1 h-screen flex flex-col items-center justify-center bg-dark-900 text-gray-300">
        <Film className="w-12 h-12 text-gray-600 mb-3" />
        <p className="text-sm font-semibold">No video currently loaded</p>
        <button
          onClick={() => setActiveTab('home')}
          className="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-semibold cursor-pointer"
        >
          Go to Home & Import URL
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 h-screen flex flex-col bg-dark-900 overflow-hidden select-none">
      {/* Editor Top Bar */}
      <header className="h-14 bg-dark-950 border-b border-dark-800 flex items-center justify-between px-6 shrink-0 z-20">
        <div className="flex items-center gap-4 overflow-hidden mr-4">
          <button
            onClick={() => {
              resetVideo();
              setActiveTab('home');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-850 hover:bg-dark-800 border border-dark-750 text-gray-300 hover:text-white text-xs font-medium transition-colors cursor-pointer shrink-0"
            title="Import different video"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>New Video</span>
          </button>

          <div className="overflow-hidden">
            <h2 className="text-xs font-bold text-gray-100 truncate">
              {videoMetadata.title}
            </h2>
            <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
              <span className="text-brand-400 font-medium">{videoMetadata.channel}</span>
              <span>•</span>
              <span>{videoMetadata.resolutions[0] || '1080p'}</span>
              <span>•</span>
              <span>{videoMetadata.frameRates[0] || 30} FPS</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setIsExportModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 text-white font-bold text-xs uppercase tracking-wider shadow-md shadow-brand-600/30 flex items-center gap-2 transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Clip</span>
          </button>
        </div>
      </header>

      {/* Main Workspace (Player + Timeline on left/center, RightPanel on right) */}
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 flex flex-col overflow-hidden">
          <VideoPlayer />
          <Timeline />
        </div>
        <RightPanel />
      </div>

      {/* Export Confirmation & Progress Modal */}
      <ExportModal />
    </div>
  );
};
