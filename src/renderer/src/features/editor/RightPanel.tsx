import React from 'react';
import {
  Film,
  Zap,
  Cpu,
  Layers,
  Settings,
  Download,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { formatTime, formatBytes } from '../../utils/time';

export const RightPanel: React.FC = () => {
  const {
    videoMetadata,
    startTime,
    endTime,
    exportMode,
    setExportMode,
    exportContainer,
    setExportContainer,
    selectedResolution,
    setSelectedResolution,
    selectedFps,
    setSelectedFps,
    hardwareInfo,
    setIsExportModalOpen,
  } = useAppStore();

  if (!videoMetadata) return null;

  const clipDuration = Math.max(0, endTime - startTime);

  // Estimate file size based on selected format bitrate
  const matchedFormat = videoMetadata.formats.find(
    (f) => f.resolution === selectedResolution && f.hasVideo
  );
  const estimatedBitrateKbps = matchedFormat?.tbr || (parseInt(selectedResolution) >= 1080 ? 6000 : 3000);
  const estimatedSizeBytes = Math.round((estimatedBitrateKbps * 1000 * clipDuration) / 8);

  return (
    <div className="w-80 h-full bg-dark-900 border-l border-dark-800 flex flex-col justify-between overflow-y-auto select-none p-5 text-gray-200">
      <div className="space-y-6">
        {/* Source Media Properties Card */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Film className="w-4 h-4 text-brand-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Source Stream Info
            </h3>
          </div>
          <div className="p-3.5 bg-dark-850 rounded-xl border border-dark-800 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-gray-400">Resolution</span>
              <span className="font-semibold text-white">
                {videoMetadata.resolutions[0] || '1080p'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-400">Frame Rate</span>
              <span className="font-semibold text-white">
                {videoMetadata.frameRates[0] || 30} FPS
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-400">Video Codec</span>
              <span className="font-semibold text-white truncate max-w-[140px] text-right">
                {videoMetadata.videoCodecs[0] || 'AVC1 / H.264'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-400">Audio Codec</span>
              <span className="font-semibold text-white">
                {videoMetadata.audioCodecs[0] || 'AAC / Opus'}
              </span>
            </div>
            {videoMetadata.isLive && (
              <div className="flex justify-between pt-1 border-t border-dark-750 text-amber-400">
                <span>Livestream Status</span>
                <span>{videoMetadata.hasDvr ? 'DVR Active' : 'No DVR'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Processing Mode Selection */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-accent-cyan" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Export Mode
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {/* Mode A: Lossless Stream Copy */}
            <button
              onClick={() => setExportMode('lossless')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                exportMode === 'lossless'
                  ? 'bg-brand-500/15 border-brand-500/50 shadow-sm shadow-brand-500/20'
                  : 'bg-dark-850 border-dark-800 hover:border-dark-700'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>Lossless</span>
                </span>
                {exportMode === 'lossless' && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-brand-500" />
                )}
              </div>
              <p className="text-[10px] text-gray-400 leading-tight">
                Stream copy without re-encoding. Zero quality loss.
              </p>
            </button>

            {/* Mode B: Frame-Accurate GPU */}
            <button
              onClick={() => setExportMode('frame_accurate')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                exportMode === 'frame_accurate'
                  ? 'bg-cyan-500/15 border-cyan-500/50 shadow-sm shadow-cyan-500/20'
                  : 'bg-dark-850 border-dark-800 hover:border-dark-700'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Accurate</span>
                </span>
                {exportMode === 'frame_accurate' && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                )}
              </div>
              <p className="text-[10px] text-gray-400 leading-tight">
                Exact cut with hardware GPU NVENC / QSV / AMF.
              </p>
            </button>
          </div>

          {exportMode === 'lossless' && (
            <div className="mt-2.5 p-2.5 bg-dark-850/60 rounded-lg border border-dark-800 text-[10px] text-gray-400 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>Lossless cuts are instant. Boundaries align with nearest source keyframes.</span>
            </div>
          )}
        </div>

        {/* Output Container & Quality */}
        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-semibold text-gray-400 mb-1.5 block">
              Output Container
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['mp4', 'mkv', 'webm'] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => setExportContainer(fmt)}
                  className={`py-1.5 rounded-lg border text-xs font-mono font-medium uppercase transition-colors cursor-pointer ${
                    exportContainer === fmt
                      ? 'bg-brand-600 text-white border-brand-500 shadow-sm'
                      : 'bg-dark-850 text-gray-400 border-dark-800 hover:text-white'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-gray-400 mb-1.5 block">
              Source Resolution
            </label>
            <select
              value={selectedResolution}
              onChange={(e) => setSelectedResolution(e.target.value)}
              className="w-full bg-dark-850 border border-dark-750 rounded-lg px-3 py-2 text-xs font-medium text-gray-200 focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              {videoMetadata.resolutions.map((res) => (
                <option key={res} value={res}>
                  {res} (Original Quality)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Clip Metrics Summary Card */}
        <div className="p-3.5 bg-dark-850 rounded-xl border border-dark-800 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-gray-400">Clip Duration:</span>
            <span className="font-mono font-bold text-brand-400">
              {formatTime(clipDuration)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-400">Estimated File Size:</span>
            <span className="font-mono font-medium text-gray-200">
              ~{formatBytes(estimatedSizeBytes)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-400">Encoder:</span>
            <span className="font-semibold text-emerald-400 truncate max-w-[150px] text-right">
              {exportMode === 'lossless'
                ? 'Stream Copy (Direct)'
                : hardwareInfo?.supportsH264Nvenc
                ? 'NVIDIA NVENC'
                : 'CPU x264'}
            </span>
          </div>
        </div>
      </div>

      {/* Primary Export Button */}
      <div className="pt-4 border-t border-dark-800">
        <button
          onClick={() => setIsExportModalOpen(true)}
          className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-brand-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-98"
        >
          <Download className="w-4 h-4" />
          <span>Export Selected Clip</span>
        </button>
      </div>
    </div>
  );
};
