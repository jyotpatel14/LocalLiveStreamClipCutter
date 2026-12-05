import React, { useEffect, useMemo, useState } from 'react';
import {
  ListVideo,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  ArrowUp,
  ArrowDown,
  FolderOpen,
  Sparkles,
  Image as ImageIcon,
  Upload,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Youtube,
  Save,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { ClipMetadataRecord, ExportQueueItem, ThumbnailStyleProfileRecord } from '../../../../shared/types';
import { formatTime, formatBytes } from '../../utils/time';

const YOUTUBE_CATEGORIES = [
  { id: '20', label: 'Gaming' },
  { id: '24', label: 'Entertainment' },
  { id: '23', label: 'Comedy' },
  { id: '22', label: 'People & Blogs' },
  { id: '28', label: 'Science & Technology' },
  { id: '17', label: 'Sports' },
];

export const ExportQueueView: React.FC = () => {
  const {
    exportQueue,
    selectedQueueItemId,
    setSelectedQueueItemId,
    loadExportQueue,
    reorderExportQueue,
    removeFromExportQueue,
    exportQueueOne,
    exportQueueAll,
    pauseExportQueue,
    resumeExportQueue,
    retryExportQueueItem,
    ytConnected,
    ytChannels,
    ytPlaylists,
    ytUploadProgress,
    connectYouTube,
    disconnectYouTube,
    loadYouTubePlaylists,
    setActiveTab,
  } = useAppStore();

  const selectedItem: ExportQueueItem | null = useMemo(() => {
    if (!exportQueue.length) return null;
    return exportQueue.find((i) => i.id === selectedQueueItemId) || exportQueue[0];
  }, [exportQueue, selectedQueueItemId]);

  // Metadata editing state
  const [metaTitle, setMetaTitle] = useState('');
  const [titleSuggestions, setTitleSuggestions] = useState<string[]>([]);
  const [metaDesc, setMetaDesc] = useState('');
  const [metaTags, setMetaTags] = useState('');
  const [metaHashtags, setMetaHashtags] = useState('');
  const [categoryId, setCategoryId] = useState('20');
  const [isGeneratingMeta, setIsGeneratingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Thumbnail Studio state
  const [styleProfiles, setStyleProfiles] = useState<ThumbnailStyleProfileRecord[]>([]);
  const [selectedStyleId, setSelectedStyleId] = useState<string>('');
  const [isAnalyzingStyle, setIsAnalyzingStyle] = useState(false);
  const [isGeneratingThumbs, setIsGeneratingThumbs] = useState(false);
  const [thumbNotice, setThumbNotice] = useState<string | null>(null);

  // YouTube Publish options
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [privacyStatus, setPrivacyStatus] = useState<'public' | 'private' | 'unlisted'>('private');
  const [madeForKids, setMadeForKids] = useState(false);
  const [containsSyntheticMedia, setContainsSyntheticMedia] = useState(false);
  const [allowEmbedding, setAllowEmbedding] = useState(true);
  const [notifySubscribers, setNotifySubscribers] = useState(true);
  const [license, setLicense] = useState<'youtube' | 'creativeCommon'>('youtube');
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.listThumbnailStyleProfiles().then(setStyleProfiles).catch(() => {});
    if (ytConnected) {
      loadYouTubePlaylists();
    }
  }, [ytConnected]);

  useEffect(() => {
    if (ytChannels.length > 0 && !selectedChannelId) {
      setSelectedChannelId(ytChannels[0].id);
    }
  }, [ytChannels]);

  useEffect(() => {
    if (!selectedItem) return;
    const m = selectedItem.metadata;
    setMetaTitle(m?.selectedTitle || selectedItem.title);
    setTitleSuggestions(m?.titleSuggestions || []);
    setMetaDesc(m?.description || selectedItem.aiExplanation || '');
    setMetaTags((m?.tags || []).join(', '));
    setMetaHashtags((m?.hashtags || []).join(' '));
    setMetaError(null);
    setThumbNotice(null);
    setPublishError(null);
  }, [selectedItem?.id]);

  const moveItem = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= exportQueue.length) return;
    const ids = exportQueue.map((i) => i.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await reorderExportQueue(ids);
  };

  const handleGenerateMetadata = async () => {
    if (!selectedItem) return;
    setIsGeneratingMeta(true);
    setMetaError(null);
    try {
      const rec = await window.electronAPI.generateClipMetadata(selectedItem.id);
      setTitleSuggestions(rec.titleSuggestions);
      setMetaTitle(rec.selectedTitle);
      setMetaDesc(rec.description);
      setMetaTags(rec.tags.join(', '));
      setMetaHashtags(rec.hashtags.join(' '));
      await loadExportQueue();
    } catch (err: any) {
      setMetaError(err.message || 'Failed generating metadata via local Qwen');
    } finally {
      setIsGeneratingMeta(false);
    }
  };

  const handleSaveMetadata = async () => {
    if (!selectedItem) return;
    const rec: ClipMetadataRecord = {
      clipId: selectedItem.id,
      titleSuggestions: titleSuggestions.length > 0 ? titleSuggestions : [metaTitle],
      selectedTitle: metaTitle,
      description: metaDesc,
      tags: metaTags.split(',').map((s) => s.trim()).filter(Boolean),
      hashtags: metaHashtags.split(/\s+/).map((s) => s.trim()).filter(Boolean),
      suggestedCategory:
        YOUTUBE_CATEGORIES.find((c) => c.id === categoryId)?.label || 'Gaming',
      modelUsed: selectedItem.metadata?.modelUsed || 'manual',
      updatedAt: new Date().toISOString(),
    };
    await window.electronAPI.saveClipMetadata(rec);
    await loadExportQueue();
  };

  const handleAnalyzeChannelStyle = async () => {
    setIsAnalyzingStyle(true);
    setThumbNotice(null);
    try {
      const ch = ytChannels.find((c) => c.id === selectedChannelId);
      const profile = await window.electronAPI.analyzeChannelThumbnailStyle({
        channelId: selectedChannelId || 'local_channel',
        channelTitle: ch?.title || 'Channel Style Profile',
      });
      const updated = await window.electronAPI.listThumbnailStyleProfiles();
      setStyleProfiles(updated);
      setSelectedStyleId(profile.id);
    } catch (err: any) {
      setThumbNotice(err.message || 'Failed analyzing channel thumbnail style');
    } finally {
      setIsAnalyzingStyle(false);
    }
  };

  const handleGenerateThumbnails = async () => {
    if (!selectedItem) return;
    setIsGeneratingThumbs(true);
    setThumbNotice(null);
    try {
      const res = await window.electronAPI.generateLocalThumbnails(
        selectedItem.id,
        selectedStyleId || undefined
      );
      if (!res.available) {
        setThumbNotice(
          res.error ||
            'Local ComfyUI thumbnail generation is unavailable until ComfyUI and a checkpoint model are configured.'
        );
      }
      await loadExportQueue();
    } catch (err: any) {
      setThumbNotice(err.message || 'Thumbnail generation failed');
    } finally {
      setIsGeneratingThumbs(false);
    }
  };

  const handleSelectThumbnail = async (thumbId: string) => {
    if (!selectedItem) return;
    await window.electronAPI.selectThumbnailCandidate(selectedItem.id, thumbId);
    await loadExportQueue();
  };

  const handlePublish = async () => {
    if (!selectedItem) return;
    setIsPublishing(true);
    setPublishError(null);
    try {
      await handleSaveMetadata();
      const selectedThumb = selectedItem.thumbnails.find((t) => t.selected) || selectedItem.thumbnails[0];
      const fullDescription = [metaDesc.trim(), metaHashtags.trim()].filter(Boolean).join('\n\n');
      await window.electronAPI.publishYouTubeClip({
        queueItemId: selectedItem.id,
        channelId: selectedChannelId,
        title: metaTitle || selectedItem.title,
        description: fullDescription,
        tags: metaTags.split(',').map((s) => s.trim()).filter(Boolean),
        categoryId,
        privacyStatus,
        madeForKids,
        containsSyntheticMedia,
        playlistId: selectedPlaylistId || undefined,
        allowEmbedding,
        notifySubscribers,
        license,
        thumbnailPath: selectedThumb?.filePath,
      });
      await loadExportQueue();
    } catch (err: any) {
      setPublishError(err.message || 'YouTube upload failed');
    } finally {
      setIsPublishing(false);
    }
  };

  const uploadState = selectedItem ? ytUploadProgress[selectedItem.id] : undefined;

  return (
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <ListVideo className="w-5 h-5 text-brand-500" />
          <div>
            <h1 className="font-bold text-sm tracking-wide text-white uppercase">
              Export Queue &amp; YouTube Publishing ({exportQueue.length})
            </h1>
            <p className="text-[11px] text-gray-400">
              Exports run through the protected clipping engine; metadata &amp; thumbnails stay local
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={exportQueueAll}
            disabled={!exportQueue.some((i) => i.status === 'Queued')}
            className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Export All Queued</span>
          </button>
          <button
            onClick={pauseExportQueue}
            className="px-3 py-2 rounded-xl bg-dark-850 hover:bg-dark-800 border border-dark-700 text-xs text-amber-300 font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Pause</span>
          </button>
          <button
            onClick={resumeExportQueue}
            className="px-3 py-2 rounded-xl bg-dark-850 hover:bg-dark-800 border border-dark-700 text-xs text-emerald-300 font-semibold cursor-pointer"
          >
            Resume
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Persistent Export Queue List */}
        <div className="lg:col-span-5 border-r border-dark-800 overflow-y-auto p-4 space-y-3">
          {exportQueue.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8">
              <ListVideo className="w-10 h-10 text-gray-600 mb-3" />
              <p className="text-sm font-bold text-gray-200">Export Queue is Empty</p>
              <p className="text-xs text-gray-400 mt-1 max-w-xs">
                Discover highlights in AI Highlights and click "Add to Export Queue" to queue clips for export &amp; publishing.
              </p>
              <button
                onClick={() => setActiveTab('discovery')}
                className="mt-4 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold cursor-pointer"
              >
                Go to AI Highlights
              </button>
            </div>
          ) : (
            exportQueue.map((item, idx) => {
              const isSelected = selectedItem?.id === item.id;
              const statusColor =
                item.status === 'Ready' || item.status === 'Uploaded'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : item.status === 'Processing'
                  ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                  : item.status === 'Failed'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : 'bg-dark-800 text-gray-300 border-dark-700';

              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedQueueItemId(item.id)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-brand-600/10 border-brand-500/60'
                      : 'bg-dark-850 border-dark-800 hover:border-dark-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="overflow-hidden">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusColor}`}>
                          {item.status}
                        </span>
                        <span className="text-[10px] text-brand-400 font-semibold">
                          {item.category}
                        </span>
                        {item.highlightScore > 0 && (
                          <span className="text-[10px] font-mono text-emerald-400">
                            {item.highlightScore}/100
                          </span>
                        )}
                      </div>
                      <h4 className="text-xs font-bold text-white truncate mt-1">{item.title}</h4>
                      <p className="text-[11px] font-mono text-gray-400 mt-0.5">
                        {formatTime(item.startTime, false)} → {formatTime(item.endTime, false)} (
                        {Math.round(item.duration)}s)
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => moveItem(idx, -1)}
                        className="p-1 text-gray-400 hover:text-white cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => moveItem(idx, 1)}
                        className="p-1 text-gray-400 hover:text-white cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => removeFromExportQueue(item.id)}
                        className="p-1 text-gray-500 hover:text-rose-400 cursor-pointer"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {item.error && (
                    <p className="text-[10px] text-rose-300 bg-rose-500/10 p-2 rounded-lg">
                      {item.error}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1" onClick={(e) => e.stopPropagation()}>
                    <div className="text-[10px] text-gray-400">
                      {item.exportedFileSize ? formatBytes(item.exportedFileSize) : `${item.mode} • ${item.container.toUpperCase()}`}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {item.status === 'Queued' && (
                        <button
                          onClick={() => exportQueueOne(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          Export Now
                        </button>
                      )}
                      {item.status === 'Failed' && (
                        <button
                          onClick={() => retryExportQueueItem(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                      {item.exportedFilePath && (
                        <>
                          <button
                            onClick={() => window.electronAPI.openFile(item.exportedFilePath!)}
                            className="p-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 text-gray-200 cursor-pointer"
                            title="Play exported clip"
                          >
                            <Play className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => window.electronAPI.openFolder(item.exportedFilePath!)}
                            className="p-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 text-gray-200 cursor-pointer"
                            title="Open folder"
                          >
                            <FolderOpen className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Local Metadata + Local Thumbnails + YouTube Publishing */}
        <div className="lg:col-span-7 overflow-y-auto p-6 space-y-6">
          {!selectedItem ? (
            <div className="h-full flex items-center justify-center text-xs text-gray-500">
              Select a queued clip on the left to prepare metadata, thumbnails, and YouTube upload.
            </div>
          ) : (
            <>
              {/* Section 1: Local Qwen Metadata Generator */}
              <section className="bg-dark-850 border border-dark-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-brand-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                      Local AI Metadata (Ollama Qwen)
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleGenerateMetadata}
                      disabled={isGeneratingMeta}
                      className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {isGeneratingMeta ? 'Generating...' : 'Generate Metadata Locally'}
                    </button>
                    <button
                      onClick={handleSaveMetadata}
                      className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 border border-dark-700 text-gray-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>

                {metaError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                    {metaError}
                  </div>
                )}

                {titleSuggestions.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] uppercase text-gray-400">
                      AI Title Suggestions (click to apply):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {titleSuggestions.map((t, i) => (
                        <button
                          key={i}
                          onClick={() => setMetaTitle(t)}
                          className={`text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer ${
                            metaTitle === t
                              ? 'bg-brand-500/20 border-brand-500 text-brand-300'
                              : 'bg-dark-900 border-dark-700 text-gray-300 hover:text-white'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">Title</label>
                    <input
                      type="text"
                      value={metaTitle}
                      onChange={(e) => setMetaTitle(e.target.value)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">
                      Description
                    </label>
                    <textarea
                      rows={3}
                      value={metaDesc}
                      onChange={(e) => setMetaDesc(e.target.value)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl p-3 text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] uppercase text-gray-400 block mb-1">
                        Tags (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={metaTags}
                        onChange={(e) => setMetaTags(e.target.value)}
                        className="w-full bg-dark-900 border border-dark-700 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase text-gray-400 block mb-1">
                        Hashtags
                      </label>
                      <input
                        type="text"
                        value={metaHashtags}
                        onChange={(e) => setMetaHashtags(e.target.value)}
                        className="w-full bg-dark-900 border border-dark-700 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Section 2: Local ComfyUI Thumbnail Studio */}
              <section className="bg-dark-850 border border-dark-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-accent-amber" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                      Local Thumbnail Studio (ComfyUI • 1280×720)
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleAnalyzeChannelStyle}
                      disabled={isAnalyzingStyle}
                      className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 border border-dark-700 text-xs text-gray-200 cursor-pointer"
                    >
                      {isAnalyzingStyle ? 'Analyzing Style...' : 'Analyze Channel Style'}
                    </button>
                    <button
                      onClick={handleGenerateThumbnails}
                      disabled={isGeneratingThumbs}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {isGeneratingThumbs ? 'Generating...' : 'Generate Thumbnails'}
                    </button>
                  </div>
                </div>

                {styleProfiles.length > 0 && (
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-gray-400">Style Profile:</span>
                    <select
                      value={selectedStyleId}
                      onChange={(e) => setSelectedStyleId(e.target.value)}
                      className="bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1 text-gray-200"
                    >
                      {styleProfiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.channelTitle} ({p.sampleCount} samples)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {thumbNotice && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{thumbNotice}</span>
                  </div>
                )}

                {selectedItem.thumbnails.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3">
                    {selectedItem.thumbnails.map((th) => (
                      <div
                        key={th.id}
                        onClick={() => handleSelectThumbnail(th.id)}
                        className={`rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                          th.selected ? 'border-brand-500 shadow-lg' : 'border-dark-800 opacity-80 hover:opacity-100'
                        }`}
                      >
                        {th.dataUrl ? (
                          <img src={th.dataUrl} alt="Thumbnail candidate" className="w-full aspect-video object-cover" />
                        ) : (
                          <div className="w-full aspect-video bg-dark-900 flex items-center justify-center text-[10px] text-gray-400">
                            {th.filePath}
                          </div>
                        )}
                        <div className="px-2.5 py-1.5 bg-dark-900 flex items-center justify-between text-[10px]">
                          <span className="text-gray-400">
                            {th.width}×{th.height} {th.format.toUpperCase()}
                          </span>
                          {th.selected && (
                            <span className="text-brand-400 font-bold">Selected</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    Export the clip first so actual gameplay frames can be extracted, then click Generate Thumbnails via local ComfyUI.
                  </p>
                )}
              </section>

              {/* Section 3: YouTube Data API v3 Publishing */}
              <section className="bg-dark-850 border border-dark-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Youtube className="w-4 h-4 text-rose-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                      YouTube Publishing (OAuth 2.0 Resumable Upload)
                    </h3>
                  </div>

                  {ytConnected ? (
                    <button
                      onClick={disconnectYouTube}
                      className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-rose-950/60 border border-dark-700 text-xs text-rose-300 cursor-pointer"
                    >
                      Disconnect YouTube
                    </button>
                  ) : (
                    <button
                      onClick={() => connectYouTube()}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Connect YouTube Account
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">Channel</label>
                    <select
                      value={selectedChannelId}
                      onChange={(e) => setSelectedChannelId(e.target.value)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-2 text-gray-200"
                    >
                      {ytChannels.length === 0 ? (
                        <option value="">Connect YouTube first</option>
                      ) : (
                        ytChannels.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.title}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">Category</label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-2 text-gray-200"
                    >
                      {YOUTUBE_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">Visibility</label>
                    <select
                      value={privacyStatus}
                      onChange={(e) => setPrivacyStatus(e.target.value as any)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-2 text-gray-200"
                    >
                      <option value="private">Private</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">Playlist</label>
                    <select
                      value={selectedPlaylistId}
                      onChange={(e) => setSelectedPlaylistId(e.target.value)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-2 text-gray-200"
                    >
                      <option value="">None</option>
                      {ytPlaylists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase text-gray-400 block mb-1">License</label>
                    <select
                      value={license}
                      onChange={(e) => setLicense(e.target.value as any)}
                      className="w-full bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-2 text-gray-200"
                    >
                      <option value="youtube">Standard YouTube License</option>
                      <option value="creativeCommon">Creative Commons - Attribution</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
                  <label className="flex items-center gap-2 text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={madeForKids}
                      onChange={(e) => setMadeForKids(e.target.checked)}
                      className="accent-brand-500"
                    />
                    <span>Made for kids</span>
                  </label>
                  <label className="flex items-center gap-2 text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowEmbedding}
                      onChange={(e) => setAllowEmbedding(e.target.checked)}
                      className="accent-brand-500"
                    />
                    <span>Allow embedding</span>
                  </label>
                  <label className="flex items-center gap-2 text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifySubscribers}
                      onChange={(e) => setNotifySubscribers(e.target.checked)}
                      className="accent-brand-500"
                    />
                    <span>Notify subscribers</span>
                  </label>
                  <label className="md:col-span-3 flex items-center gap-2 text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={containsSyntheticMedia}
                      onChange={(e) => setContainsSyntheticMedia(e.target.checked)}
                      className="accent-brand-500"
                    />
                    <span>
                      Altered or synthetic media disclosure (off by default — AI discovery/metadata does NOT make gameplay synthetic)
                    </span>
                  </label>
                </div>

                {uploadState && uploadState.status === 'uploading' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-cyan-300">Uploading clip to YouTube...</span>
                      <span className="font-mono font-bold text-white">{uploadState.percent}%</span>
                    </div>
                    <div className="h-2.5 bg-dark-900 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${uploadState.percent}%` }}
                        className="h-full bg-rose-500 transition-all"
                      />
                    </div>
                  </div>
                )}

                {selectedItem.youtubeUrl && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>Confirmed Uploaded: {selectedItem.youtubeUrl}</span>
                    </span>
                  </div>
                )}

                {publishError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                    {publishError}
                  </div>
                )}

                <button
                  onClick={handlePublish}
                  disabled={
                    isPublishing ||
                    !ytConnected ||
                    !selectedItem.exportedFilePath ||
                    !selectedChannelId
                  }
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-brand-600 hover:from-rose-500 hover:to-brand-500 disabled:opacity-40 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {isPublishing
                      ? 'Publishing to YouTube...'
                      : !selectedItem.exportedFilePath
                      ? 'Export Clip Before Publishing'
                      : 'Publish Selected Clip to YouTube'}
                  </span>
                </button>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
