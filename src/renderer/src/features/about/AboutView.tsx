import React from 'react';
import {
  Film,
  Cpu,
  ShieldCheck,
  Zap,
  CheckCircle2,
  Terminal,
  FileCode,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';

export const AboutView: React.FC = () => {
  const { hardwareInfo } = useAppStore();

  return (
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <h1 className="font-bold text-sm tracking-wide text-white uppercase">
          About & System Diagnostics
        </h1>
      </div>

      <div className="flex-1 overflow-y-auto p-8 max-w-4xl mx-auto w-full space-y-6">
        {/* App Card */}
        <div className="p-6 bg-dark-850 rounded-2xl border border-dark-800 flex items-center justify-between gap-5">
          <div className="flex items-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-brand-600 to-rose-400 flex items-center justify-center shadow-xl shadow-brand-600/30 shrink-0">
              <Film className="w-8 h-8 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-bold text-white">YouTube Clips Cutter</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-500/20 text-brand-400 border border-brand-500/30 text-[10px] font-bold">
                  Version 1.0.0
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-1 max-w-lg leading-relaxed">
                Professional desktop clipping workstation designed for extracting high-precision,
                original-quality video clips directly from YouTube URLs using hardware GPU acceleration.
              </p>
              <p className="text-xs text-gray-300 mt-2 font-medium">
                Developed by <span className="text-white font-semibold">Jyot Patel</span> in India
              </p>
            </div>
          </div>
        </div>

        {/* Hardware Status */}
        <div className="p-6 bg-dark-850 rounded-2xl border border-dark-800 space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent-cyan" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Active Hardware Acceleration
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 bg-dark-800 rounded-xl border border-dark-750">
              <span className="text-[10px] text-gray-400 uppercase tracking-wide block mb-1">
                Detected Graphics Processing Unit
              </span>
              <p className="font-bold text-white text-sm">
                {hardwareInfo?.gpuName || 'Detecting hardware...'}
              </p>
              <div className="flex items-center gap-2 mt-2 text-[11px] text-gray-400">
                <span>VRAM: {hardwareInfo?.gpuMemoryMb ? `${(hardwareInfo.gpuMemoryMb / 1024).toFixed(1)} GB` : 'N/A'}</span>
                <span>•</span>
                <span>Driver: {hardwareInfo?.gpuDriverVersion || 'Active'}</span>
              </div>
            </div>

            <div className="p-3.5 bg-dark-800 rounded-xl border border-dark-750">
              <span className="text-[10px] text-gray-400 uppercase tracking-wide block mb-1">
                Hardware Encoder Engine
              </span>
              <p className="font-bold text-emerald-400 text-sm">
                {hardwareInfo?.supportsH264Nvenc
                  ? 'NVIDIA NVENC (Hardware Active)'
                  : hardwareInfo?.supportsQsv
                  ? 'Intel Quick Sync (Hardware Active)'
                  : 'CPU Software Engine'}
              </p>
              <p className="text-[11px] text-gray-400 mt-2">
                Priority: NVENC &gt; QuickSync &gt; AMF &gt; VideoToolbox &gt; CPU
              </p>
            </div>
          </div>

          {/* Encoders List */}
          <div>
            <h4 className="text-[11px] font-semibold text-gray-400 mb-2">
              Verified FFmpeg Encoders
            </h4>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {hardwareInfo?.availableEncoders.map((enc) => (
                <div
                  key={enc.id}
                  className="p-2.5 bg-dark-800/80 rounded-lg border border-dark-750 flex items-center justify-between"
                >
                  <span className="font-mono text-gray-300 text-[11px]">{enc.id}</span>
                  <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Verified</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Legal and Compliance */}
        <div className="p-5 bg-dark-850/60 rounded-2xl border border-dark-800 text-xs text-gray-400 space-y-2 leading-relaxed">
          <div className="flex items-center gap-2 text-gray-200 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Usage &amp; Policy Notice</span>
          </div>
          <p>
            This application is intended solely for videos you own or have permission and authorization to download and clip.
            Never attempt to bypass DRM, access controls, or private video limitations.
          </p>
        </div>
      </div>
    </div>
  );
};
