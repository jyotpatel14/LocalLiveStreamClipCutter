import React, { useEffect } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { HomeView } from './features/home/HomeView';
import { EditorView } from './features/editor/EditorView';
import { DiscoveryView } from './features/discovery/DiscoveryView';
import { AnalysisHistoryView } from './features/history/AnalysisHistoryView';
import { ExportQueueView } from './features/queue/ExportQueueView';
import { HistoryView } from './features/history/HistoryView';
import { SettingsView } from './features/settings/SettingsView';
import { AboutView } from './features/about/AboutView';
import { useAppStore } from './stores/useAppStore';
import {
  ExportProgress,
  AnalysisProgressEvent,
  ExportQueueItem,
  YouTubeUploadRecord,
} from '../../shared/types';

export const App: React.FC = () => {
  const {
    activeTab,
    fetchHardwareInfo,
    loadSettings,
    loadHistory,
    fetchAiHealth,
    loadAnalysisJobs,
    loadExportQueue,
    loadYouTubeStatus,
    selectAnalysisJob,
  } = useAppStore();

  useEffect(() => {
    // Initial data loading
    fetchHardwareInfo();
    loadSettings();
    loadHistory();
    fetchAiHealth();
    loadAnalysisJobs();
    loadExportQueue();
    loadYouTubeStatus();

    // Listen to real-time export progress pushed from Electron main process
    const cleanupExport = window.electronAPI.onExportProgress((progress: ExportProgress) => {
      useAppStore.setState({ exportProgress: progress });
    });

    // Listen to real-time AI analysis progress
    const cleanupAnalysis = window.electronAPI.onAnalysisProgress((progress: AnalysisProgressEvent) => {
      const activeId = useAppStore.getState().activeAnalysisJobId;
      if (!activeId || activeId === progress.jobId) {
        useAppStore.setState({ analysisProgress: progress });
        if (progress.status === 'completed') {
          selectAnalysisJob(progress.jobId);
        }
      }
    });

    // Listen to persistent export queue updates
    const cleanupQueue = window.electronAPI.onQueueUpdated((items: ExportQueueItem[]) => {
      useAppStore.setState({ exportQueue: items });
    });

    // Listen to YouTube upload progress
    const cleanupUpload = window.electronAPI.onYouTubeUploadProgress((rec: YouTubeUploadRecord) => {
      useAppStore.setState((state) => ({
        ytUploadProgress: { ...state.ytUploadProgress, [rec.queueItemId]: rec },
      }));
    });

    return () => {
      cleanupExport();
      cleanupAnalysis();
      cleanupQueue();
      cleanupUpload();
    };
  }, []);

  return (
    <div className="flex w-screen h-screen overflow-hidden bg-dark-950 font-sans text-gray-100 select-none">
      <Sidebar />
      <main className="flex-1 flex overflow-hidden">
        {activeTab === 'home' && <HomeView />}
        {activeTab === 'editor' && <EditorView />}
        {activeTab === 'discovery' && <DiscoveryView />}
        {activeTab === 'analysis_history' && <AnalysisHistoryView />}
        {activeTab === 'queue' && <ExportQueueView />}
        {activeTab === 'history' && <HistoryView />}
        {activeTab === 'settings' && <SettingsView />}
        {activeTab === 'about' && <AboutView />}
      </main>
    </div>
  );
};

export default App;
