import React from 'react';
import {
  Film,
  Home,
  Scissors,
  Clock,
  Settings,
  Info,
  Cpu,
  Zap,
  Sparkles,
  ListVideo,
  FileText,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';

export const Sidebar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    videoMetadata,
    hardwareInfo,
    analysisProgress,
    analysisCandidates,
    analysisJobs,
    exportQueue,
  } = useAppStore();

  const discoveryBadge =
    analysisProgress?.status === 'running'
      ? `${analysisProgress.overallProgress}%`
      : analysisCandidates.length > 0
      ? `${analysisCandidates.length}`
      : undefined;

  const navItems = [
    { id: 'home' as const, label: 'Home', icon: Home },
    {
      id: 'editor' as const,
      label: 'Clip Editor',
      icon: Scissors,
      badge: videoMetadata ? 'Active' : undefined,
    },
    {
      id: 'discovery' as const,
      label: 'AI Highlights',
      icon: Sparkles,
      badge: discoveryBadge,
    },
    {
      id: 'analysis_history' as const,
      label: 'Analysis History',
      icon: FileText,
      badge: analysisJobs.length > 0 ? `${analysisJobs.length}` : undefined,
    },
    {
      id: 'queue' as const,
      label: 'Export & Publish',
      icon: ListVideo,
      badge: exportQueue.length > 0 ? `${exportQueue.length}` : undefined,
    },
    { id: 'history' as const, label: 'Export History', icon: Clock },
    { id: 'settings' as const, label: 'Settings', icon: Settings },
    { id: 'about' as const, label: 'About', icon: Info },
  ];

  return (
    <aside className="w-64 h-screen bg-dark-950 border-r border-dark-800 flex flex-col justify-between select-none">
      {/* Brand Header */}
      <div>
        <div className="h-16 flex items-center px-6 gap-3 border-b border-dark-800/60 bg-dark-900/40">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-brand-600 to-rose-400 flex items-center justify-center shadow-lg shadow-brand-600/30">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-bold text-sm tracking-wide text-white">YT CLIPS CUTTER</h1>
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-400 border border-brand-500/30">
                v1.0.0
              </span>
            </div>
            <p className="text-[10px] text-gray-400 font-medium tracking-wider uppercase">
              GPU Accelerated
            </p>
          </div>
        </div>

        {/* Navigation List */}
        <nav className="p-3 space-y-1 mt-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-medium text-xs transition-all duration-200 group ${
                  isActive
                    ? 'bg-brand-600/15 text-brand-500 border border-brand-500/30 shadow-sm shadow-brand-500/10'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-dark-850 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 transition-transform group-hover:scale-110 ${
                      isActive ? 'text-brand-500' : 'text-gray-400 group-hover:text-gray-200'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[9px] font-semibold bg-brand-500/20 text-brand-400 px-2 py-0.5 rounded-full border border-brand-500/30 animate-pulse">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Hardware Status Widget at Bottom */}
      <div className="m-3 space-y-2.5">
        <div className="p-4 border-t border-dark-800/80 bg-dark-900/60 rounded-2xl border">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5 text-accent-emerald" />
              <span className="text-[11px] font-semibold text-gray-300">GPU Acceleration</span>
            </div>
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
          </div>
          <p className="text-[11px] font-medium text-gray-200 truncate">
            {hardwareInfo?.gpuName || 'Detecting GPU...'}
          </p>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-dark-800 text-[10px] text-gray-400">
            <div className="flex items-center gap-1">
              <Zap className="w-3 h-3 text-amber-400" />
              <span>{hardwareInfo?.supportsH264Nvenc ? 'NVENC Active' : 'Active Engine'}</span>
            </div>
            <span>{hardwareInfo?.gpuMemoryMb ? `${(hardwareInfo.gpuMemoryMb / 1024).toFixed(0)} GB VRAM` : 'Hardware'}</span>
          </div>
        </div>

        <div className="px-2 pb-1 text-center space-y-0.5">
          <p className="text-[10px] font-medium text-gray-400">
            Version 1.0.0
          </p>
          <p className="text-[10px] text-gray-500">
            Developed by <span className="text-gray-300 font-semibold">Jyot Patel</span> in India
          </p>
        </div>
      </div>
    </aside>
  );
};
