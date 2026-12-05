import React, { useState } from 'react';
import {
  Settings,
  Cpu,
  FolderOpen,
  Sliders,
  Shield,
  Sparkles,
  Image as ImageIcon,
  Youtube,
  AudioWaveform,
  ListVideo,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { DEFAULT_SETTINGS, HIGHLIGHT_CATEGORIES } from '../../../../shared/constants';

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, hardwareInfo, aiHealth, fetchAiHealth } = useAppStore();

  const [hfTokenInput, setHfTokenInput] = useState('');
  const [modelCacheMsg, setModelCacheMsg] = useState<string | null>(null);
  const [isCachingPyannote, setIsCachingPyannote] = useState(false);
  const [isCachingWhisper, setIsCachingWhisper] = useState(false);

  const localAi = settings.localAi || DEFAULT_SETTINGS.localAi!;
  const audio = settings.audioAnalysis || DEFAULT_SETTINGS.audioAnalysis!;
  const thumb = settings.thumbnailGen || DEFAULT_SETTINGS.thumbnailGen!;
  const queueCfg = settings.exportQueue || DEFAULT_SETTINGS.exportQueue!;
  const privacy = settings.privacy || DEFAULT_SETTINGS.privacy!;
  const ytOAuth = settings.youtubeOAuth || DEFAULT_SETTINGS.youtubeOAuth!;

  const handleCacheWhisper = async () => {
    setIsCachingWhisper(true);
    setModelCacheMsg(null);
    try {
      const res = await window.electronAPI.downloadWhisperWeights(localAi.asrModel);
      setModelCacheMsg(`Cached faster-whisper "${res.model}" locally for offline use.`);
    } catch (err: any) {
      setModelCacheMsg(err.message || 'Failed caching Whisper weights');
    } finally {
      setIsCachingWhisper(false);
    }
  };

  const handleCachePyannote = async () => {
    if (!hfTokenInput.trim()) {
      setModelCacheMsg('Enter your free Hugging Face Read token first (accept terms on pyannote/speaker-diarization-3.1).');
      return;
    }
    setIsCachingPyannote(true);
    setModelCacheMsg(null);
    try {
      const res = await window.electronAPI.downloadPyannoteWeights(hfTokenInput.trim());
      setHfTokenInput('');
      setModelCacheMsg(`Cached "${res.model}" locally. Future analyses run completely offline.`);
    } catch (err: any) {
      setModelCacheMsg(err.message || 'Failed caching pyannote weights');
    } finally {
      setIsCachingPyannote(false);
    }
  };

  const handleSelectExportDir = async () => {
    try {
      const dir = await window.electronAPI.selectExportDirectory();
      if (dir) {
        await updateSettings({ defaultExportDirectory: dir });
      }
    } catch {}
  };

  const handleSelectQueueExportDir = async () => {
    try {
      const dir = await window.electronAPI.selectExportDirectory();
      if (dir) {
        await updateSettings({ exportQueue: { ...queueCfg, outputDirectory: dir } });
      }
    } catch {}
  };

  const toggleCategory = (cat: string) => {
    const exists = audio.enabledCategories.includes(cat);
    const next = exists
      ? audio.enabledCategories.filter((c) => c !== cat)
      : [...audio.enabledCategories, cat];
    updateSettings({ audioAnalysis: { ...audio, enabledCategories: next } });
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

        {/* Section 4: Local AI Runtime & Models */}
        <section className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-dark-800">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-500" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                Local AI Models &amp; Ollama Settings
              </h2>
            </div>
            <button
              onClick={fetchAiHealth}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-dark-800 hover:bg-dark-700 border border-dark-700 text-cyan-400 cursor-pointer"
            >
              Test Local Services
            </button>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Ollama Base URL (Localhost)
                </label>
                <input
                  type="text"
                  value={localAi.ollamaBaseUrl}
                  onChange={(e) =>
                    updateSettings({ localAi: { ...localAi, ollamaBaseUrl: e.target.value } })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Python Executable Path (Optional Override)
                </label>
                <input
                  type="text"
                  value={localAi.pythonExecutable}
                  onChange={(e) =>
                    updateSettings({ localAi: { ...localAi, pythonExecutable: e.target.value } })
                  }
                  placeholder="Auto-detected Python 3.10+"
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Primary Reasoning Model
                </label>
                <input
                  type="text"
                  value={localAi.primaryReasoningModel}
                  onChange={(e) =>
                    updateSettings({
                      localAi: { ...localAi, primaryReasoningModel: e.target.value },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Secondary Reasoning Model
                </label>
                <input
                  type="text"
                  value={localAi.secondaryReasoningModel}
                  onChange={(e) =>
                    updateSettings({
                      localAi: { ...localAi, secondaryReasoningModel: e.target.value },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Embedding Model
                </label>
                <input
                  type="text"
                  value={localAi.embeddingModel}
                  onChange={(e) =>
                    updateSettings({ localAi: { ...localAi, embeddingModel: e.target.value } })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  faster-whisper ASR Model
                </label>
                <select
                  value={localAi.asrModel}
                  onChange={(e) =>
                    updateSettings({ localAi: { ...localAi, asrModel: e.target.value } })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white"
                >
                  <option value="large-v3-turbo">large-v3-turbo (Recommended Fast + Multilingual)</option>
                  <option value="large-v3">large-v3 (Highest Accuracy)</option>
                  <option value="medium">medium</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  ASR Compute Device
                </label>
                <select
                  value={localAi.asrComputeDevice}
                  onChange={(e) =>
                    updateSettings({
                      localAi: { ...localAi, asrComputeDevice: e.target.value as any },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white"
                >
                  <option value="auto">Auto (CUDA GPU if available)</option>
                  <option value="cuda">NVIDIA CUDA GPU</option>
                  <option value="cpu">CPU Only</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Max Processing Concurrency
                </label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={localAi.maxConcurrency}
                  onChange={(e) =>
                    updateSettings({
                      localAi: { ...localAi, maxConcurrency: Number(e.target.value) || 1 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
            </div>

            {aiHealth && (
              <div className="p-3 rounded-xl bg-dark-900 border border-dark-800 text-[11px] text-gray-300 space-y-1">
                <div>
                  Ollama:{' '}
                  <strong className={aiHealth.ollama?.available ? 'text-emerald-400' : 'text-rose-400'}>
                    {aiHealth.ollama?.available
                      ? `Connected (${aiHealth.ollama.models.join(', ')})`
                      : aiHealth.ollama?.error || 'Unavailable'}
                  </strong>
                </div>
                <div>
                  Python Audio Service:{' '}
                  <strong className={aiHealth.pythonServiceRunning ? 'text-emerald-400' : 'text-amber-400'}>
                    {aiHealth.pythonServiceRunning ? `Running on port ${aiHealth.pythonPort}` : 'Standby'}
                  </strong>
                </div>
              </div>
            )}

            {/* One-Time Offline Model Caching */}
            <div className="p-4 rounded-xl bg-dark-900/70 border border-dark-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-white">One-Time Local Weight Caching (Offline After Setup)</h4>
                  <p className="text-[11px] text-gray-400">
                    For strongest Hindi &amp; Gujarati transcription, select <code className="text-cyan-400">large-v3</code> above and cache it once. If pyannote is not cached, local acoustic speaker clustering runs automatically with zero tokens.
                  </p>
                </div>
                <button
                  onClick={handleCacheWhisper}
                  disabled={isCachingWhisper}
                  className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  {isCachingWhisper ? 'Caching Whisper...' : `Cache Whisper (${localAi.asrModel})`}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-dark-800">
                <input
                  type="password"
                  value={hfTokenInput}
                  onChange={(e) => setHfTokenInput(e.target.value)}
                  placeholder="Optional free Hugging Face token (hf_...) for pyannote/speaker-diarization-3.1"
                  className="flex-1 min-w-[240px] bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white font-mono"
                />
                <button
                  onClick={handleCachePyannote}
                  disabled={isCachingPyannote}
                  className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 border border-dark-700 text-cyan-300 font-semibold cursor-pointer"
                >
                  {isCachingPyannote ? 'Caching pyannote...' : 'Cache pyannote 3.1'}
                </button>
              </div>

              {modelCacheMsg && (
                <p className="text-[11px] text-emerald-300">{modelCacheMsg}</p>
              )}
            </div>
          </div>
        </section>

        {/* Section 5: Audio Analysis & Discovery Settings */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <AudioWaveform className="w-4 h-4 text-accent-cyan" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Audio Intelligence &amp; Highlight Boundaries
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4 text-xs">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="col-span-2 md:col-span-4">
                <label className="text-[10px] uppercase text-gray-400 block mb-1">
                  Primary Speech Language (Supports English, Hindi, Gujarati)
                </label>
                <select
                  value={audio.languageHint || 'auto'}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, languageHint: e.target.value as any },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                >
                  <option value="auto">Auto-Detect Multilingual (English / Hindi / Gujarati)</option>
                  <option value="gu">Gujarati Primary (ગુજરાતી + English/Hindi)</option>
                  <option value="hi">Hindi Primary (हिन्दी + English)</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Chunk (sec)</label>
                <input
                  type="number"
                  value={audio.chunkDurationSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, chunkDurationSeconds: Number(e.target.value) || 60 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Overlap (sec)</label>
                <input
                  type="number"
                  value={audio.overlapSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, overlapSeconds: Number(e.target.value) || 5 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Pad Before (sec)</label>
                <input
                  type="number"
                  value={audio.contextPaddingBeforeSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: {
                        ...audio,
                        contextPaddingBeforeSeconds: Number(e.target.value) || 10,
                      },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Pad After (sec)</label>
                <input
                  type="number"
                  value={audio.contextPaddingAfterSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: {
                        ...audio,
                        contextPaddingAfterSeconds: Number(e.target.value) || 15,
                      },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Min Clip (sec)</label>
                <input
                  type="number"
                  value={audio.minClipDurationSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, minClipDurationSeconds: Number(e.target.value) || 10 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Max Clip (sec)</label>
                <input
                  type="number"
                  value={audio.maxClipDurationSeconds}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, maxClipDurationSeconds: Number(e.target.value) || 90 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase text-gray-400 block mb-1">Min Score (0-100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={audio.highlightThreshold}
                  onChange={(e) =>
                    updateSettings({
                      audioAnalysis: { ...audio, highlightThreshold: Number(e.target.value) || 55 },
                    })
                  }
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-1.5 text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-2 border-t border-dark-750">
              {[
                { key: 'enableVad', label: 'Silero VAD' },
                { key: 'enableDiarization', label: 'Speaker Diarization' },
                { key: 'enableAcoustics', label: 'Librosa Acoustics' },
                { key: 'enableAudioEvents', label: 'YAMNet Audio Events' },
                { key: 'enableEmbeddings', label: 'Nomic Embeddings Index' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-2 text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={(audio as any)[item.key]}
                    onChange={(e) =>
                      updateSettings({
                        audioAnalysis: { ...audio, [item.key]: e.target.checked },
                      })
                    }
                    className="accent-brand-500"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="pt-2 border-t border-dark-750">
              <label className="text-[10px] uppercase text-gray-400 block mb-2">
                Enabled Highlight Categories
              </label>
              <div className="flex flex-wrap gap-1.5">
                {HIGHLIGHT_CATEGORIES.map((cat) => {
                  const active = audio.enabledCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      onClick={() => toggleCategory(cat)}
                      className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer ${
                        active
                          ? 'bg-brand-500/20 border-brand-500/40 text-brand-300'
                          : 'bg-dark-900 border-dark-700 text-gray-500'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Section 6: Thumbnail & ComfyUI Settings */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <ImageIcon className="w-4 h-4 text-accent-amber" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Local Thumbnail Generation (ComfyUI)
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                Local ComfyUI Endpoint
              </label>
              <input
                type="text"
                value={thumb.comfyuiEndpoint}
                onChange={(e) =>
                  updateSettings({ thumbnailGen: { ...thumb, comfyuiEndpoint: e.target.value } })
                }
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                Local Checkpoint Model (Optional)
              </label>
              <input
                type="text"
                value={thumb.localImageModel}
                onChange={(e) =>
                  updateSettings({ thumbnailGen: { ...thumb, localImageModel: e.target.value } })
                }
                placeholder="Auto-select first local ComfyUI checkpoint"
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                Candidates per Clip (3–5)
              </label>
              <input
                type="number"
                min={3}
                max={5}
                value={thumb.candidateCount}
                onChange={(e) =>
                  updateSettings({
                    thumbnailGen: { ...thumb, candidateCount: Number(e.target.value) || 4 },
                  })
                }
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                Format
              </label>
              <select
                value={thumb.format}
                onChange={(e) =>
                  updateSettings({ thumbnailGen: { ...thumb, format: e.target.value as any } })
                }
                className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white uppercase"
              >
                <option value="png">PNG (1280×720)</option>
                <option value="jpg">JPEG (1280×720)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Section 7: Export Queue & YouTube OAuth */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <Youtube className="w-4 h-4 text-rose-500" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Export Queue &amp; YouTube OAuth 2.0 Credentials
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-4 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                Queue Export Output Directory
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 font-mono text-gray-300 truncate">
                  {queueCfg.outputDirectory || settings.defaultExportDirectory || 'Default videos folder'}
                </div>
                <button
                  onClick={handleSelectQueueExportDir}
                  className="px-3.5 py-2 bg-dark-750 hover:bg-dark-700 border border-dark-700 text-gray-200 font-semibold rounded-xl cursor-pointer"
                >
                  Change...
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-dark-750">
              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Google Desktop OAuth Client ID
                </label>
                <input
                  type="text"
                  value={ytOAuth.clientId}
                  onChange={(e) =>
                    updateSettings({ youtubeOAuth: { ...ytOAuth, clientId: e.target.value } })
                  }
                  placeholder="xxxxx.apps.googleusercontent.com"
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Google Desktop OAuth Client Secret
                </label>
                <input
                  type="password"
                  value={ytOAuth.clientSecret}
                  onChange={(e) =>
                    updateSettings({ youtubeOAuth: { ...ytOAuth, clientSecret: e.target.value } })
                  }
                  placeholder="Stored locally in userData settings.json"
                  className="w-full bg-dark-800 border border-dark-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 8: Privacy & Explicit Local-Only Mode */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-dark-800">
            <Shield className="w-4 h-4 text-emerald-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-300">
              Privacy &amp; Local-Only AI Enforcement
            </h2>
          </div>

          <div className="p-5 bg-dark-850 rounded-2xl border border-dark-800 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <label className="font-semibold text-white block">
                  Explicit Local-Only AI Mode
                </label>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Enforces zero external AI inference, zero cloud transcription/embeddings/thumbnails, zero telemetry, and strictly user-initiated YouTube API operations.
                </p>
              </div>
              <input
                type="checkbox"
                checked={privacy.localOnlyMode}
                onChange={(e) =>
                  updateSettings({ privacy: { ...privacy, localOnlyMode: e.target.checked } })
                }
                className="w-5 h-5 accent-emerald-500 rounded cursor-pointer"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
