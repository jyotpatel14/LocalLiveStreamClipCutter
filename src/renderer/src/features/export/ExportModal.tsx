import React, { useState } from 'react';
import {
  X,
  Download,
  FolderOpen,
  Play,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Zap,
  Cpu,
  Layers,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime, formatBytes } from '../../utils/time';

export const ExportModal: React.FC = () => {
  const {
    isExportModalOpen,
    setIsExportModalOpen,
    videoMetadata,
    startTime,
    endTime,
    exportMode,
    exportContainer,
    selectedResolution,
    selectedFps,
    customFilename,
    setCustomFilename,
    settings,
    updateSettings,
    hardwareInfo,
    startExport,
    cancelExport,
    isExporting,
    exportProgress,
    exportResult,
  } = useAppStore();

  const [copied, setCopied] = useState(false);

  if (!isExportModalOpen || !videoMetadata) return null;

  const clipDuration = Math.max(0, endTime - startTime);

  const handleSelectDirectory = async () => {
    try {
      const dir = await window.electronAPI.selectExportDirectory();
      if (dir) {
        await updateSettings({ defaultExportDirectory: dir });
      }
    } catch {}
  };

  const handleOpenFile = async () => {
    if (exportResult?.outputPath) {
      await window.electronAPI.openFile(exportResult.outputPath);
    }
  };

  const handleOpenFolder = async () => {
    if (exportResult?.outputPath) {
      await window.electronAPI.openFolder(exportResult.outputPath);
    }
  };

  const handleCopyPath = () => {
    if (exportResult?.outputPath) {
      navigator.clipboard.writeText(exportResult.outputPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isCompleted = exportProgress?.stage === 'completed';
  const isFailed = exportProgress?.stage === 'failed';
  const isCancelled = exportProgress?.stage === 'cancelled';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 select-none">
      <div className="w-full max-w-xl bg-dark-900 border border-dark-750 rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="h-14 px-6 border-b border-dark-800 flex items-center justify-between bg-dark-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-brand-500/20 text-brand-400 flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <h2 className="font-bold text-sm text-white">
              {isCompleted
                ? 'Export Completed'
                : isExporting
                ? 'Exporting Clip...'
                : 'Export Confirmation'}
            </h2>
          </div>
          {!isExporting && (
            <button
              onClick={() => setIsExportModalOpen(false)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* STATE 1: Completed */}
          {isCompleted && exportResult ? (
            <div className="text-center py-4 space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 border-2 border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Clip Successfully Exported</h3>
                <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                  Preserved source quality and saved to your local storage.
                </p>
              </div>

              {/* Output Info Card */}
              <div className="p-4 bg-dark-850 rounded-xl border border-dark-800 text-left space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-400">File Name:</span>
                  <span className="font-medium text-white truncate max-w-[280px]">
                    {exportResult.outputPath.split(/[\\/]/).pop() || `${customFilename || 'clip'}.${exportContainer}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Resolution & FPS:</span>
                  <span className="font-medium text-white">
                    {exportResult.resolution} @ {exportResult.fps} FPS
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Clip Duration:</span>
                  <span className="font-mono text-brand-400 font-semibold">
                    {formatTime(exportResult.duration)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">File Size:</span>
                  <span className="font-medium text-white">
                    {formatBytes(exportResult.fileSize)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Encoder:</span>
                  <span className="font-medium text-emerald-400">
                    {exportResult.encoderUsed}
                  </span>
                </div>
                <div className="pt-2 border-t border-dark-750 flex justify-between items-center text-[11px]">
                  <span className="text-gray-400 truncate max-w-[340px]">
                    {exportResult.outputPath}
                  </span>
                  <button
                    onClick={handleCopyPath}
                    className="p-1 hover:text-white text-gray-400 transition-colors cursor-pointer"
                    title="Copy File Path"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  onClick={handleOpenFile}
                  className="py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-md shadow-brand-600/30"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Open File</span>
                </button>
                <button
                  onClick={handleOpenFolder}
                  className="py-2.5 px-4 rounded-xl bg-dark-800 hover:bg-dark-750 border border-dark-700 text-gray-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Folder</span>
                </button>
              </div>
            </div>
          ) : isExporting ? (
            /* STATE 2: Export In Progress */
            <div className="space-y-6 py-2">
              <div>
                <div className="flex justify-between items-center mb-2 text-xs">
                  <span className="text-gray-300 font-semibold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-brand-500 animate-ping" />
                    <span>{exportProgress?.stageMessage || 'Processing clip...'}</span>
                  </span>
                  <span className="font-mono font-bold text-white text-sm">
                    {exportProgress?.percent || 0}%
                  </span>
                </div>
                {/* Progress Bar */}
                <div className="h-3 w-full bg-dark-800 rounded-full overflow-hidden p-0.5 border border-dark-700">
                  <div
                    style={{ width: `${exportProgress?.percent || 0}%` }}
                    className="h-full bg-gradient-to-r from-brand-600 via-rose-500 to-cyan-400 rounded-full transition-all duration-300"
                  />
                </div>
              </div>

              {/* Live Technical Details Card */}
              <div className="p-4 bg-dark-850 rounded-xl border border-dark-800 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-400">Active Pipeline:</span>
                  <span className="font-semibold text-cyan-400">
                    {exportProgress?.activeProcessingMethod || 'Rendering'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Processed Duration:</span>
                  <span className="font-mono text-gray-200">
                    {formatTime(exportProgress?.processedSeconds || 0, false)} / {formatTime(clipDuration, false)}
                  </span>
                </div>
                {(exportProgress?.speed || exportProgress?.currentFps) && (
                  <div className="flex justify-between">
                    <span className="text-gray-400">Processing Speed:</span>
                    <span className="font-mono text-emerald-400">
                      {[
                        exportProgress?.speed,
                        exportProgress?.currentFps ? `${exportProgress.currentFps} fps` : null,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </span>
                  </div>
                )}
                {exportProgress?.estimatedRemainingTime && (
                  <div className="flex justify-between">
                    <span className="text-gray-400">Estimated Remaining:</span>
                    <span className="font-mono text-amber-300">
                      {exportProgress.estimatedRemainingTime}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-400">Resolution:</span>
                  <span className="text-gray-200 font-medium">
                    {selectedResolution} ({exportContainer.toUpperCase()})
                  </span>
                </div>
              </div>

              {/* Cancel Button */}
              <button
                onClick={cancelExport}
                className="w-full py-2.5 rounded-xl bg-dark-800 hover:bg-rose-950/60 border border-dark-700 hover:border-rose-500/40 text-gray-300 hover:text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel Export
              </button>
            </div>
          ) : (
            /* STATE 3: Pre-Export Confirmation */
            <div className="space-y-4">
              {/* Summary Specs */}
              <div className="p-4 bg-dark-850 rounded-xl border border-dark-800 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-400">Clip Start:</span>
                  <span className="font-mono text-gray-200">{formatTime(startTime)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Clip End:</span>
                  <span className="font-mono text-gray-200">{formatTime(endTime)}</span>
                </div>
                <div className="flex justify-between border-t border-dark-750 pt-2">
                  <span className="text-gray-400 font-semibold">Clip Duration:</span>
                  <span className="font-mono font-bold text-brand-400">
                    {formatTime(clipDuration)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Resolution & Format:</span>
                  <span className="font-semibold text-white">
                    {selectedResolution} • {exportContainer.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Processing Mode:</span>
                  <span className="font-semibold text-emerald-400 flex items-center gap-1">
                    {exportMode === 'lossless' ? (
                      <>
                        <Zap className="w-3.5 h-3.5 text-amber-400" />
                        <span>Lossless Stream Copy</span>
                      </>
                    ) : (
                      <>
                        <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Frame-Accurate ({hardwareInfo?.gpuName || 'GPU NVENC'})</span>
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* Custom Filename */}
              <div>
                <label className="text-[11px] font-semibold text-gray-400 mb-1 block">
                  File Name
                </label>
                <div className="flex items-center bg-dark-850 border border-dark-750 rounded-xl px-3 py-2 text-xs">
                  <input
                    type="text"
                    value={customFilename}
                    onChange={(e) => setCustomFilename(e.target.value)}
                    className="flex-1 bg-transparent text-white focus:outline-none"
                    placeholder="Enter file name..."
                  />
                  <span className="text-gray-500 font-mono">.{exportContainer}</span>
                </div>
              </div>

              {/* Output Directory Picker */}
              <div>
                <label className="text-[11px] font-semibold text-gray-400 mb-1 block">
                  Output Directory
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-dark-850 border border-dark-750 rounded-xl px-3 py-2 text-xs text-gray-300 truncate">
                    {settings.defaultExportDirectory || 'Default Videos folder'}
                  </div>
                  <button
                    onClick={handleSelectDirectory}
                    className="px-3 py-2 bg-dark-800 hover:bg-dark-750 border border-dark-700 text-gray-300 hover:text-white rounded-xl text-xs font-medium transition-colors cursor-pointer"
                  >
                    Browse...
                  </button>
                </div>
              </div>

              {isFailed && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Export Failed</p>
                    <p className="mt-0.5">{exportProgress?.error}</p>
                  </div>
                </div>
              )}

              {/* Start Button */}
              <button
                onClick={startExport}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-brand-600/30 transition-all cursor-pointer"
              >
                Start Export Now
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
