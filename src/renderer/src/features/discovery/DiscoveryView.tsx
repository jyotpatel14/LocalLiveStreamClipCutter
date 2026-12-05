import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Link2,
  FolderOpen,
  Search,
  Filter,
  Users,
  Volume2,
  Plus,
  AlertCircle,
  RefreshCw,
  Check,
  Cpu,
  MessageSquare,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { HIGHLIGHT_CATEGORIES } from '../../../../shared/constants';
import { HighlightCandidate } from '../../../../shared/types';
import { formatTime } from '../../utils/time';
import { ProcessingDashboard } from './ProcessingDashboard';
import { YouTubeIframePlayer } from './YouTubeIframePlayer';

const PROMPT_EXAMPLES = [
  'There were a number of jumpscares, and I explicitly mentioned jumpscares shortly after experiencing one.',
  'Find funny conversations with Discord friends.',
  'Find moments where I scream, get scared, or celebrate winning.',
  'Find moments where everyone starts laughing or I make sarcastic comments.',
];

export const DiscoveryView: React.FC = () => {
  const {
    aiHealth,
    fetchAiHealth,
    startAiService,
    analysisJobs,
    activeAnalysisJobId,
    analysisProgress,
    analysisCandidates,
    analysisSpeakers,
    analysisTranscript,
    analysisError,
    isStartingAnalysis,
    selectAnalysisJob,
    startAnalysis,
    pauseAnalysis,
    resumeAnalysis,
    cancelAnalysis,
    retryAnalysisStage,
    renameSpeaker,
    addToExportQueue,
    setActiveTab,
    loadVideo,
    setClipBounds,
    settings,
    updateSettings,
  } = useAppStore();

  const [urlInput, setUrlInput] = useState('');
  const [localMediaPath, setLocalMediaPath] = useState('');
  const [userPrompt, setUserPrompt] = useState('');
  const [languageHint, setLanguageHint] = useState<'auto' | 'en' | 'hi' | 'gu'>(
    settings.audioAnalysis?.languageHint || 'auto'
  );
  const [resultsTab, setResultsTab] = useState<'candidates' | 'transcript'>('candidates');
  const [seekNonce, setSeekNonce] = useState(0);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [editedBounds, setEditedBounds] = useState<Record<string, { start: number; end: number }>>({});

  // Filters & Semantic Search
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [minScore, setMinScore] = useState(0);
  const [speakerFilter, setSpeakerFilter] = useState('ALL');
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticResults, setSemanticResults] = useState<any[]>([]);
  const [isSearchingSemantic, setIsSearchingSemantic] = useState(false);

  // Speaker renaming
  const [speakerEdits, setSpeakerEdits] = useState<Record<string, string>>({});
  const [playingSampleUrl, setPlayingSampleUrl] = useState<string | null>(null);

  const activeJob = useMemo(
    () => analysisJobs.find((j) => j.jobId === activeAnalysisJobId) || null,
    [analysisJobs, activeAnalysisJobId]
  );

  const filteredCandidates = useMemo(() => {
    return analysisCandidates.filter((c) => {
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (c.score < minScore) return false;
      if (speakerFilter !== 'ALL' && !c.speakers.includes(speakerFilter)) return false;
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        const hay = `${c.title} ${c.transcript_excerpt} ${c.what_happened} ${c.why_interesting} ${c.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analysisCandidates, categoryFilter, minScore, speakerFilter, searchText]);

  const selectedCandidate: HighlightCandidate | null = useMemo(() => {
    if (!filteredCandidates.length) return null;
    return (
      filteredCandidates.find((c) => c.id === selectedCandidateId) || filteredCandidates[0]
    );
  }, [filteredCandidates, selectedCandidateId]);

  const activeBounds = selectedCandidate
    ? editedBounds[selectedCandidate.id] || {
        start: selectedCandidate.start,
        end: selectedCandidate.end,
      }
    : null;

  const handleSelectLocalMedia = async () => {
    const p = await window.electronAPI.selectLocalMedia();
    if (p) setLocalMediaPath(p);
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() && !localMediaPath.trim()) return;
    await startAnalysis({
      videoUrl: urlInput.trim(),
      localMediaPath: localMediaPath.trim() || undefined,
      userPrompt: userPrompt.trim() || undefined,
      languageHint,
    });
  };

  const handlePlaySpeakerSample = async (samplePath?: string | null) => {
    if (!samplePath) return;
    const dataUrl = await window.electronAPI.getSpeakerSampleAudio(samplePath);
    if (dataUrl) {
      setPlayingSampleUrl(dataUrl);
    }
  };

  const handleSemanticSearch = async () => {
    if (!activeAnalysisJobId || !semanticQuery.trim()) return;
    setIsSearchingSemantic(true);
    try {
      const results = await window.electronAPI.semanticSearchTranscript(
        activeAnalysisJobId,
        semanticQuery.trim(),
        8
      );
      setSemanticResults(results);
    } catch {
      setSemanticResults([]);
    } finally {
      setIsSearchingSemantic(false);
    }
  };

  const handleAddCandidateToQueue = async (cand: HighlightCandidate) => {
    const bounds = editedBounds[cand.id] || { start: cand.start, end: cand.end };
    await addToExportQueue({
      jobId: cand.job_id,
      candidateId: cand.id,
      sourceVideoId: activeJob?.videoId || 'unknown',
      sourceVideoUrl: activeJob?.videoUrl || urlInput,
      sourceTitle: activeJob?.title || 'Livestream',
      title: cand.title,
      startTime: bounds.start,
      endTime: bounds.end,
      category: cand.category,
      transcriptExcerpt: cand.transcript_excerpt,
      aiExplanation: `${cand.what_happened} ${cand.why_interesting}`.trim(),
      highlightScore: cand.score,
    });
  };

  const handleOpenInManualEditor = async (cand: HighlightCandidate) => {
    if (!activeJob?.videoUrl) return;
    const bounds = editedBounds[cand.id] || { start: cand.start, end: cand.end };
    await loadVideo(activeJob.videoUrl);
    setClipBounds(bounds.start, bounds.end);
    setActiveTab('editor');
  };

  const useSecondary = Boolean(settings.localAi?.useSecondaryModel);

  return (
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <Sparkles className="w-5 h-5 text-brand-500" />
          <div>
            <h1 className="font-bold text-sm tracking-wide text-white uppercase">
              Local AI Highlight Discovery
            </h1>
            <p className="text-[11px] text-gray-400">
              100% local Ollama + faster-whisper + Silero VAD + pyannote + Librosa + YAMNet
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {analysisJobs.length > 0 && (
            <select
              value={activeAnalysisJobId || ''}
              onChange={(e) => selectAnalysisJob(e.target.value)}
              className="bg-dark-850 border border-dark-700 text-xs text-gray-200 px-3 py-1.5 rounded-xl max-w-[260px]"
            >
              {analysisJobs.map((j) => (
                <option key={j.jobId} value={j.jobId}>
                  [{j.status}] {j.title.slice(0, 32)} ({j.overallProgress}%)
                </option>
              ))}
            </select>
          )}
          <button
            onClick={fetchAiHealth}
            className="px-3 py-1.5 rounded-xl bg-dark-850 hover:bg-dark-800 border border-dark-700 text-xs text-gray-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check Local AI</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Local Runtime Health Banner */}
        {aiHealth && !aiHealth.ollama?.available && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-200">
                  Local Ollama Runtime Unavailable (No Cloud Fallback)
                </p>
                <p className="text-rose-300 mt-0.5">
                  {aiHealth.ollama?.error || 'Start Ollama locally (`ollama serve`) on http://127.0.0.1:11434.'}
                </p>
              </div>
            </div>
            <button
              onClick={fetchAiHealth}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold shrink-0 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        )}

        {aiHealth && !aiHealth.pythonServiceRunning && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-start gap-3">
              <Cpu className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-200">Python Audio Service Standby</p>
                <p className="text-amber-300/90 mt-0.5">
                  {aiHealth.pythonError ||
                    'Service starts automatically when you launch analysis, or click Start Service to verify.'}
                </p>
              </div>
            </div>
            <button
              onClick={startAiService}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold shrink-0 cursor-pointer"
            >
              Start Service
            </button>
          </div>
        )}

        {/* Launch New Analysis Form */}
        <form
          onSubmit={handleStart}
          className="bg-dark-850 border border-dark-800 rounded-2xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 flex items-center bg-dark-900 border border-dark-700 focus-within:border-brand-500 rounded-xl px-3 py-2">
              <Link2 className="w-4 h-4 text-gray-400 mr-2 shrink-0" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="YouTube Livestream / VOD URL (supports 4-8 hour recordings)"
                className="flex-1 bg-transparent text-xs text-white placeholder-gray-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectLocalMedia}
                className="flex-1 px-3 py-2 rounded-xl bg-dark-900 hover:bg-dark-800 border border-dark-700 text-xs text-gray-300 flex items-center justify-center gap-2 truncate cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">
                  {localMediaPath ? localMediaPath.split(/[\\/]/).pop() : 'Or Pick Local OBS File'}
                </span>
              </button>
              {localMediaPath && (
                <button
                  type="button"
                  onClick={() => setLocalMediaPath('')}
                  className="text-xs text-gray-400 hover:text-white px-2 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Optional User Context Prompt */}
          <div className="space-y-2">
            <label className="text-[11px] font-semibold text-gray-300 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-accent-violet" />
              <span>Optional Highlight Guidance Prompt</span>
            </label>
            <textarea
              rows={2}
              value={userPrompt}
              onChange={(e) => setUserPrompt(e.target.value)}
              placeholder='Optional: e.g. "There were a number of jumpscares, and I explicitly mentioned jumpscares shortly after experiencing one."'
              className="w-full bg-dark-900 border border-dark-700 focus:border-brand-500 rounded-xl p-3 text-xs text-white placeholder-gray-500 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {PROMPT_EXAMPLES.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setUserPrompt(ex)}
                  className="text-[10px] px-2.5 py-1 rounded-full bg-dark-900 hover:bg-dark-800 border border-dark-700 text-gray-400 hover:text-gray-200 cursor-pointer"
                >
                  + {ex.slice(0, 52)}...
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-gray-400">Local Qwen Model:</span>
                <select
                  value={useSecondary ? 'secondary' : 'primary'}
                  onChange={(e) =>
                    updateSettings({
                      localAi: {
                        ...settings.localAi!,
                        useSecondaryModel: e.target.value === 'secondary',
                      },
                    })
                  }
                  className="bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1.5 text-xs text-gray-200"
                >
                  <option value="primary">
                    {settings.localAi?.primaryReasoningModel || 'qwen3.5:35b-a3b'} (Primary Deep Context)
                  </option>
                  <option value="secondary">
                    {settings.localAi?.secondaryReasoningModel || 'qwen3:14b'} (Fast 12GB VRAM Fit)
                  </option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-gray-400">Speech Language:</span>
                <select
                  value={languageHint}
                  onChange={(e) => setLanguageHint(e.target.value as any)}
                  className="bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1.5 text-xs text-gray-200"
                >
                  <option value="auto">Auto-Detect (English / Hindi / Gujarati)</option>
                  <option value="gu">Gujarati Primary (ગુજરાતી + EN/HI)</option>
                  <option value="hi">Hindi Primary (हिन्दी + EN)</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isStartingAnalysis || (!urlInput.trim() && !localMediaPath.trim())}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-rose-600 hover:from-brand-500 hover:to-rose-500 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-lg shadow-brand-600/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isStartingAnalysis ? 'Starting Analysis...' : 'Start Local AI Analysis'}</span>
            </button>
          </div>

          {analysisError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {analysisError}
            </div>
          )}
        </form>

        {/* Detailed 15-Stage Real-Time Progress Dashboard */}
        {analysisProgress && (
          <ProcessingDashboard
            progress={analysisProgress}
            onPause={pauseAnalysis}
            onResume={resumeAnalysis}
            onCancel={cancelAnalysis}
            onRetryStage={retryAnalysisStage}
          />
        )}

        {/* Speaker Diarization Assignment & Sample Replay */}
        {analysisSpeakers.length > 0 && (
          <div className="bg-dark-850 border border-dark-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-accent-cyan" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Detected Speakers ({analysisSpeakers.length})
                </h3>
              </div>
              {playingSampleUrl && (
                <audio src={playingSampleUrl} controls autoPlay className="h-7" />
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {analysisSpeakers.map((sp) => (
                <div
                  key={sp.id}
                  className="p-3 rounded-xl bg-dark-900 border border-dark-800 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-200">{sp.display_name}</span>
                    <button
                      onClick={() => handlePlaySpeakerSample(sp.sample_audio_path)}
                      disabled={!sp.sample_audio_path}
                      className="p-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 disabled:opacity-40 text-cyan-400 cursor-pointer"
                      title="Replay speaker voice sample"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[10px] text-gray-400">
                    {sp.segment_count} segments • {Math.round(sp.total_duration_seconds)}s speech
                  </p>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={speakerEdits[sp.id] ?? sp.display_name}
                      onChange={(e) =>
                        setSpeakerEdits({ ...speakerEdits, [sp.id]: e.target.value })
                      }
                      placeholder="e.g. Me / Discord Friend 1"
                      className="flex-1 bg-dark-850 border border-dark-700 rounded-lg px-2 py-1 text-[11px] text-white"
                    />
                    <button
                      onClick={() => renameSpeaker(sp.id, speakerEdits[sp.id] ?? sp.display_name)}
                      className="px-2 py-1 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[10px] font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Candidates & YouTube IFrame Preview Workspace */}
        {(analysisCandidates.length > 0 || activeJob) && (
          <div className="space-y-4">
            {/* Search & Filters Bar */}
            <div className="bg-dark-850 border border-dark-800 rounded-2xl p-4 flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center bg-dark-900 border border-dark-700 rounded-xl px-3 py-1.5 flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-gray-400 mr-2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Filter candidates by title, transcript, or explanation..."
                  className="flex-1 bg-transparent text-white focus:outline-none"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-dark-900 border border-dark-700 rounded-xl px-3 py-1.5 text-gray-200"
              >
                <option value="ALL">All Categories</option>
                {HIGHLIGHT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={speakerFilter}
                onChange={(e) => setSpeakerFilter(e.target.value)}
                className="bg-dark-900 border border-dark-700 rounded-xl px-3 py-1.5 text-gray-200"
              >
                <option value="ALL">All Speakers</option>
                {analysisSpeakers.map((sp) => (
                  <option key={sp.id} value={sp.display_name}>
                    {sp.display_name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-gray-400" />
                <span className="text-gray-400">Min Score: {minScore}</span>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={5}
                  value={minScore}
                  onChange={(e) => setMinScore(Number(e.target.value))}
                  className="w-24 accent-brand-500"
                />
              </div>

              {/* Optional Nomic Semantic Search */}
              {activeAnalysisJobId && (
                <div className="w-full flex items-center gap-2 pt-2 border-t border-dark-800">
                  <input
                    type="text"
                    value={semanticQuery}
                    onChange={(e) => setSemanticQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSemanticSearch()}
                    placeholder="Semantic transcript search (local nomic-embed-text)..."
                    className="flex-1 bg-dark-900 border border-dark-700 rounded-xl px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    onClick={handleSemanticSearch}
                    disabled={isSearchingSemantic || !semanticQuery.trim()}
                    className="px-3 py-1.5 rounded-xl bg-dark-800 hover:bg-dark-700 border border-dark-700 text-cyan-400 font-semibold cursor-pointer"
                  >
                    {isSearchingSemantic ? 'Searching...' : 'Semantic Search'}
                  </button>
                </div>
              )}

              {semanticResults.length > 0 && (
                <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                  {semanticResults.map((r) => (
                    <div
                      key={r.segment_id}
                      className="p-2 rounded-lg bg-dark-900 border border-dark-800 text-[11px] flex justify-between gap-2"
                    >
                      <span className="text-gray-300 truncate">
                        <strong className="text-cyan-400 font-mono">
                          {formatTime(r.start, false)}
                        </strong>{' '}
                        ({r.language}) {r.text}
                      </span>
                      <span className="font-mono text-emerald-400 shrink-0">
                        {Math.round(r.similarity * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Candidate Cards + Full Transcript & Preview Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Candidate List or Full Transcript */}
              <div className="lg:col-span-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 bg-dark-850 p-1 rounded-xl border border-dark-800">
                    <button
                      onClick={() => setResultsTab('candidates')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        resultsTab === 'candidates'
                          ? 'bg-brand-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      Highlight Candidates ({filteredCandidates.length})
                    </button>
                    <button
                      onClick={() => setResultsTab('transcript')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        resultsTab === 'transcript'
                          ? 'bg-brand-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      Full Transcript ({analysisTranscript.length})
                    </button>
                  </div>
                </div>

                {resultsTab === 'transcript' ? (
                  <div className="bg-dark-850 border border-dark-800 rounded-2xl divide-y divide-dark-800 max-h-[68vh] overflow-y-auto">
                    {analysisTranscript.length === 0 ? (
                      <div className="p-8 text-center text-xs text-gray-400">
                        Transcript segments will appear here once Stage 6 completes.
                      </div>
                    ) : (
                      analysisTranscript
                        .filter((seg) => {
                          if (speakerFilter !== 'ALL') {
                            const sp = analysisSpeakers.find((s) => s.id === seg.speakerId);
                            if (sp?.display_name !== speakerFilter && seg.speakerId !== speakerFilter) return false;
                          }
                          if (searchText.trim()) {
                            return seg.text.toLowerCase().includes(searchText.toLowerCase());
                          }
                          return true;
                        })
                        .map((seg) => {
                          const spName =
                            analysisSpeakers.find((s) => s.id === seg.speakerId)?.display_name ||
                            seg.speakerId;
                          return (
                            <div
                              key={seg.id}
                              onClick={() => {
                                if (selectedCandidate) {
                                  setEditedBounds({
                                    ...editedBounds,
                                    [selectedCandidate.id]: {
                                      start: seg.start,
                                      end: Math.max(seg.end, seg.start + 15),
                                    },
                                  });
                                  setSeekNonce((n) => n + 1);
                                }
                              }}
                              className="p-3 hover:bg-dark-900/60 cursor-pointer text-xs space-y-1"
                              title="Click to jump preview player to this line"
                            >
                              <div className="flex items-center gap-2 text-[10px]">
                                <span className="font-mono text-cyan-400 font-semibold">
                                  {formatTime(seg.start, false)} – {formatTime(seg.end, false)}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-300 font-semibold">
                                  {spName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-dark-800 text-gray-300 uppercase font-mono">
                                  {seg.language}
                                </span>
                              </div>
                              <p className="text-gray-200 select-text leading-relaxed">{seg.text}</p>
                            </div>
                          );
                        })
                    )}
                  </div>
                ) : filteredCandidates.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-dark-850 border border-dark-800 text-center text-xs text-gray-400">
                    No highlight candidates match the current filters yet.
                  </div>
                ) : (
                  filteredCandidates.map((cand) => {
                    const isSelected = selectedCandidate?.id === cand.id;
                    const bounds = editedBounds[cand.id] || { start: cand.start, end: cand.end };
                    return (
                      <div
                        key={cand.id}
                        onClick={() => setSelectedCandidateId(cand.id)}
                        className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                          isSelected
                            ? 'bg-brand-600/10 border-brand-500/60 shadow-lg shadow-brand-600/10'
                            : 'bg-dark-850 border-dark-800 hover:border-dark-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-brand-500/20 text-brand-400 font-bold text-[10px]">
                                {cand.category}
                              </span>
                              <span className="font-mono text-[11px] text-cyan-400 font-semibold">
                                {formatTime(bounds.start, false)} → {formatTime(bounds.end, false)} (
                                {Math.round(bounds.end - bounds.start)}s)
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-white mt-1">{cand.title}</h4>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono font-bold text-xs">
                              {cand.score}/100
                            </span>
                            <div className="text-[10px] text-gray-400 mt-1">
                              Conf: {Math.round(cand.confidence * 100)}%
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 text-[10px] text-gray-400">
                          <span>Languages: {cand.languages.join(', ')}</span>
                          <span>•</span>
                          <span>Speakers: {cand.speakers.join(', ')}</span>
                        </div>

                        {cand.transcript_excerpt && (
                          <p className="text-xs text-gray-300 bg-dark-900/70 p-2.5 rounded-xl border border-dark-800 italic">
                            "{cand.transcript_excerpt}"
                          </p>
                        )}

                        <div className="text-[11px] text-gray-300 space-y-1">
                          {cand.what_happened && (
                            <p>
                              <strong className="text-gray-200">What happened:</strong>{' '}
                              {cand.what_happened}
                            </p>
                          )}
                          {cand.why_detected && (
                            <p>
                              <strong className="text-gray-200">Detection:</strong>{' '}
                              {cand.why_detected}
                            </p>
                          )}
                          {cand.why_interesting && (
                            <p>
                              <strong className="text-gray-200">Why interesting:</strong>{' '}
                              {cand.why_interesting}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddCandidateToQueue(cand);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Export Queue</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right: YouTube IFrame Player Preview */}
              <div className="lg:col-span-6">
                {selectedCandidate && activeBounds && activeJob && (
                  <div className="sticky top-0 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
                      Original Livestream Preview (YouTube IFrame Player)
                    </h3>
                    <YouTubeIframePlayer
                      videoId={activeJob.videoId}
                      videoUrl={activeJob.videoUrl}
                      startTime={activeBounds.start}
                      endTime={activeBounds.end}
                      seekNonce={seekNonce}
                      onChangeBounds={(s, e) =>
                        setEditedBounds({
                          ...editedBounds,
                          [selectedCandidate.id]: { start: s, end: e },
                        })
                      }
                      onAddToExportQueue={() => handleAddCandidateToQueue(selectedCandidate)}
                      onOpenInManualEditor={() => handleOpenInManualEditor(selectedCandidate)}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
