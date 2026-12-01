import React, { useEffect } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { HomeView } from './features/home/HomeView';
import { EditorView } from './features/editor/EditorView';
import { HistoryView } from './features/history/HistoryView';
import { SettingsView } from './features/settings/SettingsView';
import { AboutView } from './features/about/AboutView';
import { useAppStore } from './stores/useAppStore';

export const App: React.FC = () => {
  const {
    activeTab,
    fetchHardwareInfo,
    loadSettings,
    loadHistory,
  } = useAppStore();

  useEffect(() => {
    // Initial data loading
    fetchHardwareInfo();
    loadSettings();
    loadHistory();

    // Listen to real-time export progress pushed from Electron main process
    const cleanup = window.electronAPI.onExportProgress((progress) => {
      useAppStore.setState({ exportProgress: progress });
    });

    return () => {
      cleanup();
    };
  }, []);

  return (
    <div className="flex w-screen h-screen overflow-hidden bg-dark-950 font-sans text-gray-100 select-none">
      <Sidebar />
      <main className="flex-1 flex overflow-hidden">
        {activeTab === 'home' && <HomeView />}
        {activeTab === 'editor' && <EditorView />}
        {activeTab === 'history' && <HistoryView />}
        {activeTab === 'settings' && <SettingsView />}
        {activeTab === 'about' && <AboutView />}
      </main>
    </div>
  );
};

export default App;
