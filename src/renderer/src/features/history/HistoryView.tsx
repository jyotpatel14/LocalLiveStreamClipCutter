import React from 'react';
import {
  Clock,
  Play,
  FolderOpen,
  Trash2,
  FileVideo,
  Zap,
  Cpu,
  Layers,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime, formatBytes } from '../../utils/time';

export const HistoryView: React.FC = () => {
  const { history, deleteHistoryItem, clearHistory, setActiveTab } = useAppStore();

  const handleOpenFile = async (filePath: string) => {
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
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <Clock className="w-5 h-5 text-brand-500" />
          <h1 className="font-bold text-sm tracking-wide text-white uppercase">
            Export History ({history.length})
          </h1>
        </div>
        {history.length > 0 && (
          <button
            onClick={() => {
              if (window.confirm('Are you sure you want to clear export history? Files on disk will remain.')) {
                clearHistory();
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-rose-950/50 border border-dark-700 hover:border-rose-500/30 text-gray-300 hover:text-rose-300 text-xs font-medium transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {/* History Content */}
      <div className="flex-1 overflow-y-auto p-8">
        {history.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-dark-800 border border-dark-700 flex items-center justify-center text-gray-500 mb-4">
              <FileVideo className="w-8 h-8" />
            </div>
            <h3 className="text-sm font-bold text-gray-200">No Exported Clips Yet</h3>
            <p className="text-xs text-gray-400 mt-1 max-w-sm">
              Clips you export will appear here for easy playback and file access.
            </p>
            <button
              onClick={() => setActiveTab('home')}
              className="mt-5 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs cursor-pointer shadow-md shadow-brand-600/20"
            >
              Export a Clip Now
            </button>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto space-y-3">
            {history.map((item) => (
              <div
                key={item.id}
                className="p-4 bg-dark-850 border border-dark-800 hover:border-dark-700 rounded-2xl flex items-center justify-between transition-all group"
              >
                <div className="flex items-center gap-4 overflow-hidden mr-4">
                  <div className="w-12 h-12 rounded-xl bg-dark-750 flex items-center justify-center shrink-0 border border-dark-700 text-gray-400 group-hover:text-brand-400 transition-colors">
                    <FileVideo className="w-6 h-6" />
                  </div>
                  <div className="overflow-hidden">
                    <h4 className="text-xs font-bold text-gray-100 truncate">
                      {item.title}
                    </h4>
                    <div className="flex items-center gap-3 text-[11px] text-gray-400 mt-1">
                      <span className="font-mono text-brand-400 font-semibold">
                        {formatTime(item.duration, false)}
                      </span>
                      <span>•</span>
                      <span>{item.resolution}</span>
                      <span>•</span>
                      <span>{formatBytes(item.fileSize)}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1 text-emerald-400">
                        {item.mode === 'lossless' ? (
                          <>
                            <Zap className="w-3 h-3 text-amber-400" />
                            <span>Lossless</span>
                          </>
                        ) : (
                          <>
                            <Cpu className="w-3 h-3 text-cyan-400" />
                            <span>{item.encoderUsed}</span>
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-500 truncate mt-0.5 font-mono">
                      {item.filePath}
                    </p>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleOpenFile(item.filePath)}
                    title="Play File"
                    className="p-2 rounded-xl bg-dark-750 hover:bg-dark-700 border border-dark-700 text-gray-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                  </button>
                  <button
                    onClick={() => handleOpenFolder(item.filePath)}
                    title="Open Containing Folder"
                    className="p-2 rounded-xl bg-dark-750 hover:bg-dark-700 border border-dark-700 text-gray-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => deleteHistoryItem(item.id)}
                    title="Remove from history"
                    className="p-2 rounded-xl hover:bg-rose-950/40 border border-transparent hover:border-rose-500/30 text-gray-500 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
