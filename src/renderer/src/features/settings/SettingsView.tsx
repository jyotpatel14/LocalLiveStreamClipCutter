import React from 'react';
import {
  Settings,
  Cpu,
  FolderOpen,
  Sliders,
  Check,
  Shield,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, hardwareInfo } = useAppStore();

  const handleSelectExportDir = async () => {
    try {
      const dir = await window.electronAPI.selectExportDirectory();
      if (dir) {
        await updateSettings({ defaultExportDirectory: dir });
      }
    } catch {}
  };

  return (
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden select-none">
      {/* Header */}
      <div className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <Settings className="w-5 h-5 text-brand-500" />
          <h1 className="font-bold text-sm tracking-wide text-white uppercase">
            Application Settings
          </h1>
        </div>
      </div>

      {/* Settings Form */}
      <div className="flex-1 overflow-y-auto p-8 max-w-4xl mx-auto w-full space-y-8">
        {/* Section 1: Hardware & Video Processing */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <Cpu className="w-4 h-4 text-accent-cyan" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Hardware & Video Processing
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4">
            {/* Preferred Encoder */}
            <div className="flex items-center justify-between">
              <div>
                <label className="text-xs font-semibold text-white block">
                  Hardware Acceleration
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Enable GPU encoding with NVIDIA NVENC, Intel Quick Sync, or AMD AMF.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.hardwareAcceleration}
                onChange={(e) => updateSettings({ hardwareAcceleration: e.target.checked })}
                className="w-5 h-5 accent-brand-500 rounded cursor-pointer"
              />
            </div>

            {/* Encoder Selection */}
            <div className="flex items-center justify-between pt-3 border-t border-dark-750">
              <div>
                <label className="text-xs font-semibold text-white block">
                  Preferred Video Encoder
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Currently detected: <strong className="text-emerald-400">{hardwareInfo?.gpuName || 'GPU'}</strong>
                </p>
              </div>
              <select
                value={settings.preferredEncoder}
                onChange={(e) => updateSettings({ preferredEncoder: e.target.value as any })}
                className="bg-dark-800 border border-dark-700 text-gray-200 text-xs px-3 py-1.5 rounded-xl focus:outline-none focus:border-brand-500 cursor-pointer"
              >
                <option value="auto">Automatic (Highest Priority GPU)</option>
                <option value="nvidia_nvenc">NVIDIA NVENC</option>
                <option value="intel_qsv">Intel Quick Sync</option>
                <option value="amd_amf">AMD AMF</option>
                <option value="cpu">CPU Software (x264 / x265)</option>
              </select>
            </div>

            {/* Prefer Lossless */}
            <div className="flex items-center justify-between pt-3 border-t border-dark-750">
              <div>
                <label className="text-xs font-semibold text-white block">
                  Prefer Lossless Stream Copy by Default
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  When enabled, avoids re-encoding and exports instantly at nearest keyframes.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.preferLossless}
                onChange={(e) => updateSettings({ preferLossless: e.target.checked })}
                className="w-5 h-5 accent-brand-500 rounded cursor-pointer"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Storage & File Management */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <FolderOpen className="w-4 h-4 text-accent-emerald" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Storage & Export Folders
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4">
            <div>
              <label className="text-xs font-semibold text-white block mb-1">
                Default Export Location
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-xs font-mono text-gray-300 truncate">
                  {settings.defaultExportDirectory || 'Default user videos path'}
                </div>
                <button
                  onClick={handleSelectExportDir}
                  className="px-3.5 py-2 bg-dark-750 hover:bg-dark-700 border border-dark-700 text-gray-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  Change...
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-dark-750">
              <div>
                <label className="text-xs font-semibold text-white block">
                  Automatically Clean Temporary Files
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Removes temporary streams and frame chunks immediately after export finishes.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.autoCleanTemp}
                onChange={(e) => updateSettings({ autoCleanTemp: e.target.checked })}
                className="w-5 h-5 accent-brand-500 rounded cursor-pointer"
              />
            </div>
          </div>
        </section>

        {/* Section 3: Interface & Timeline */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <Sliders className="w-4 h-4 text-accent-violet" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Timeline & Editing Preferences
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-xs font-semibold text-white block">
                  Default Container Format
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Output container applied to new projects.
                </p>
              </div>
              <select
                value={settings.defaultFormat}
                onChange={(e) => updateSettings({ defaultFormat: e.target.value as any })}
                className="bg-dark-800 border border-dark-700 text-gray-200 text-xs px-3 py-1.5 rounded-xl focus:outline-none focus:border-brand-500 cursor-pointer uppercase"
              >
                <option value="mp4">MP4 (Default)</option>
                <option value="mkv">MKV</option>
                <option value="webm">WebM</option>
              </select>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
