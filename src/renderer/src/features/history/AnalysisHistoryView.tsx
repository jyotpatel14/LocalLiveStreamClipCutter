import React, { useMemo, useState } from 'react';
import {
  FileText,
  Sparkles,
  Search,
  Trash2,
  Plus,
  Copy,
  Check,
  Users,
  Clock,
  ExternalLink,
  Info,
  HardDrive,
  X,
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore';
import { AnalysisJobSummary } from '../../../../shared/types';
import { formatTime, formatBytes } from '../../utils/time';

export const AnalysisHistoryView: React.FC = () => {
  const {
    analysisJobs,
    activeAnalysisJobId,
    analysisCandidates,
    analysisSpeakers,
    analysisTranscript,
    selectAnalysisJob,
    deleteAnalysisJob,
    loadAnalysisJobs,
    addToExportQueue,
    setActiveTab,
  } = useAppStore();

  const [detailTab, setDetailTab] = useState<'highlights' | 'transcript'>('highlights');
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState('ALL');
  const [languageFilter, setLanguageFilter] = useState('ALL');
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [infoJob, setInfoJob] = useState<AnalysisJobSummary | null>(null);

  const activeJob = useMemo(
    () => analysisJobs.find((j) => j.jobId === activeAnalysisJobId) || null,
    [analysisJobs, activeAnalysisJobId]
  );

  const speakerNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of analysisSpeakers) {
      map[s.id] = s.display_name;
    }
    return map;
  }, [analysisSpeakers]);

  const filteredTranscript = useMemo(() => {
    return analysisTranscript.filter((seg) => {
      const spName = speakerNames[seg.speakerId] || seg.speakerId;
      if (speakerFilter !== 'ALL' && spName !== speakerFilter && seg.speakerId !== speakerFilter) {
        return false;
      }
      if (languageFilter !== 'ALL' && seg.language !== languageFilter) {
        return false;
      }
      if (transcriptQuery.trim()) {
        const q = transcriptQuery.toLowerCase();
        if (!seg.text.toLowerCase().includes(q) && !spName.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [analysisTranscript, speakerNames, speakerFilter, languageFilter, transcriptQuery]);

  const availableLanguages = useMemo(
    () => Array.from(new Set(analysisTranscript.map((s) => s.language).filter(Boolean))),
    [analysisTranscript]
  );

  const handleCopyTranscript = () => {
    const text = filteredTranscript
      .map(
        (s) =>
          `[${formatTime(s.start, false)} - ${formatTime(s.end, false)}] (${s.language}) ${
            speakerNames[s.speakerId] || s.speakerId
          }: ${s.text}`
      )
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopiedTranscript(true);
    setTimeout(() => setCopiedTranscript(false), 2000);
  };

  return (
    <div className="flex-1 h-screen bg-dark-900 text-gray-100 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="h-16 px-8 border-b border-dark-800 flex items-center justify-between bg-dark-950/60 shrink-0">
        <div className="flex items-center gap-3">
          <FileText className="w-5 h-5 text-brand-500" />
          <div>
            <h1 className="font-bold text-sm tracking-wide text-white uppercase">
              Analysis History ({analysisJobs.length})
            </h1>
            <p className="text-[11px] text-gray-400">
              Browse all past AI analyses, discovered highlights, speakers, and full multilingual transcripts
            </p>
          </div>
        </div>
        {activeJob && (
          <button
            onClick={() => setActiveTab('discovery')}
            className="px-3.5 py-2 rounded-xl bg-dark-850 hover:bg-dark-800 border border-dark-700 text-xs font-semibold text-cyan-400 flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open in AI Highlights</span>
          </button>
        )}
      </header>

      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Saved Analysis Jobs List */}
        <div className="lg:col-span-4 border-r border-dark-800 overflow-y-auto p-4 space-y-3">
          {analysisJobs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6">
              <Sparkles className="w-10 h-10 text-gray-600 mb-3" />
              <p className="text-sm font-bold text-gray-200">No Analyses Yet</p>
              <p className="text-xs text-gray-400 mt-1">
                Run an analysis in AI Highlights to see its saved highlights and full transcript here.
              </p>
              <button
                onClick={() => setActiveTab('discovery')}
                className="mt-4 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold cursor-pointer"
              >
                Go to AI Highlights
              </button>
            </div>
          ) : (
            analysisJobs.map((job) => {
              const isSelected = job.jobId === activeAnalysisJobId;
              const statusColor =
                job.status === 'completed'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : job.status === 'failed'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : job.status === 'paused'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30';

              return (
                <div
                  key={job.jobId}
                  onClick={() => selectAnalysisJob(job.jobId)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-brand-600/10 border-brand-500/60'
                      : 'bg-dark-850 border-dark-800 hover:border-dark-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="overflow-hidden">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${statusColor}`}>
                          {job.status}
                        </span>
                        <span className="text-[10px] font-mono text-gray-400">
                          {job.overallProgress}%
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-white truncate mt-1.5">{job.title}</h4>
                      <p className="text-[11px] text-gray-400 truncate">
                        {job.channel} • {formatTime(job.durationSeconds || 0, false)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          await loadAnalysisJobs();
                          const refreshed = useAppStore
                            .getState()
                            .analysisJobs.find((j) => j.jobId === job.jobId);
                          setInfoJob(refreshed || job);
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-cyan-300 hover:bg-dark-800 cursor-pointer"
                        title="Item info, disk usage & delete"
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteAnalysisJob(job.jobId);
                        }}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-rose-400 hover:bg-rose-950/40 cursor-pointer"
                        title="Delete saved analysis & disk files"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {job.userPrompt && (
                    <p className="text-[10px] text-gray-400 italic truncate">
                      Prompt: "{job.userPrompt}"
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      <span>{new Date(job.createdAt).toLocaleString()}</span>
                    </span>
                    {job.diskSizeBytes !== undefined && (
                      <span className="font-mono text-gray-400">
                        {formatBytes(job.diskSizeBytes)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Highlights + Full Transcript Detail */}
        <div className="lg:col-span-8 overflow-y-auto p-6 space-y-5">
          {!activeJob ? (
            <div className="h-full flex items-center justify-center text-xs text-gray-500">
              Select an analysis on the left to inspect its highlights and transcript.
            </div>
          ) : (
            <>
              {/* Job Summary & Tab Toggle */}
              <div className="bg-dark-850 border border-dark-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-white">{activeJob.title}</h2>
                  <p className="text-xs text-gray-400">
                    {activeJob.channel} • Duration {formatTime(activeJob.durationSeconds || 0, false)} •{' '}
                    {analysisSpeakers.length} speaker(s) • {analysisCandidates.length} highlight(s) •{' '}
                    {analysisTranscript.length} transcript segment(s)
                  </p>
                </div>

                <div className="flex items-center gap-1.5 bg-dark-900 p-1 rounded-xl border border-dark-800">
                  <button
                    onClick={() => setDetailTab('highlights')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      detailTab === 'highlights'
                        ? 'bg-brand-600 text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    Highlights ({analysisCandidates.length})
                  </button>
                  <button
                    onClick={() => setDetailTab('transcript')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      detailTab === 'transcript'
                        ? 'bg-brand-600 text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    Full Transcript ({analysisTranscript.length})
                  </button>
                </div>
              </div>

              {detailTab === 'highlights' ? (
                <div className="space-y-3">
                  {analysisCandidates.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-dark-850 border border-dark-800 text-center text-xs text-gray-400">
                      No highlights recorded for this analysis yet.
                    </div>
                  ) : (
                    analysisCandidates.map((cand) => (
                      <div
                        key={cand.id}
                        className="p-4 rounded-2xl bg-dark-850 border border-dark-800 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-brand-500/20 text-brand-400 font-bold text-[10px]">
                                {cand.category}
                              </span>
                              <span className="font-mono text-[11px] text-cyan-400 font-semibold">
                                {formatTime(cand.start, false)} → {formatTime(cand.end, false)} (
                                {Math.round(cand.duration)}s)
                              </span>
                              <span className="text-[10px] text-gray-400">
                                {cand.languages.join(', ')} • {cand.speakers.join(', ')}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-white mt-1">{cand.title}</h4>
                          </div>
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono font-bold text-xs shrink-0">
                            {cand.score}/100
                          </span>
                        </div>

                        {cand.transcript_excerpt && (
                          <p className="text-xs text-gray-300 bg-dark-900/70 p-2.5 rounded-xl border border-dark-800 italic">
                            "{cand.transcript_excerpt}"
                          </p>
                        )}

                        <div className="text-[11px] text-gray-300 space-y-1">
                          {cand.what_happened && (
                            <p>
                              <strong className="text-gray-200">What happened:</strong> {cand.what_happened}
                            </p>
                          )}
                          {cand.why_detected && (
                            <p>
                              <strong className="text-gray-200">Detection:</strong> {cand.why_detected}
                            </p>
                          )}
                          {cand.why_interesting && (
                            <p>
                              <strong className="text-gray-200">Why interesting:</strong> {cand.why_interesting}
                            </p>
                          )}
                        </div>

                        <div className="flex justify-end">
                          <button
                            onClick={() =>
                              addToExportQueue({
                                jobId: cand.job_id,
                                candidateId: cand.id,
                                sourceVideoId: activeJob.videoId,
                                sourceVideoUrl: activeJob.videoUrl,
                                sourceTitle: activeJob.title,
                                title: cand.title,
                                startTime: cand.start,
                                endTime: cand.end,
                                category: cand.category,
                                transcriptExcerpt: cand.transcript_excerpt,
                                aiExplanation: `${cand.what_happened} ${cand.why_interesting}`.trim(),
                                highlightScore: cand.score,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add to Export Queue</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Transcript Filter & Copy Toolbar */}
                  <div className="bg-dark-850 border border-dark-800 rounded-2xl p-3.5 flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="flex items-center bg-dark-900 border border-dark-700 rounded-xl px-3 py-1.5 flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-gray-400 mr-2" />
                      <input
                        type="text"
                        value={transcriptQuery}
                        onChange={(e) => setTranscriptQuery(e.target.value)}
                        placeholder="Search transcript (English, Hindi, Gujarati)..."
                        className="flex-1 bg-transparent text-white focus:outline-none"
                      />
                    </div>

                    <select
                      value={speakerFilter}
                      onChange={(e) => setSpeakerFilter(e.target.value)}
                      className="bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-1.5 text-gray-200"
                    >
                      <option value="ALL">All Speakers</option>
                      {analysisSpeakers.map((sp) => (
                        <option key={sp.id} value={sp.display_name}>
                          {sp.display_name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={languageFilter}
                      onChange={(e) => setLanguageFilter(e.target.value)}
                      className="bg-dark-900 border border-dark-700 rounded-xl px-2.5 py-1.5 text-gray-200"
                    >
                      <option value="ALL">All Languages</option>
                      {availableLanguages.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang.toUpperCase()}
                        </option>
                      ))}
                    </select>

                    <button
                      onClick={handleCopyTranscript}
                      disabled={filteredTranscript.length === 0}
                      className="px-3 py-1.5 rounded-xl bg-dark-800 hover:bg-dark-700 border border-dark-700 text-gray-200 font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedTranscript ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedTranscript ? 'Copied' : 'Copy Transcript'}</span>
                    </button>
                  </div>

                  {/* Transcript Segments */}
                  <div className="bg-dark-850 border border-dark-800 rounded-2xl divide-y divide-dark-800 max-h-[60vh] overflow-y-auto">
                    {filteredTranscript.length === 0 ? (
                      <div className="p-8 text-center text-xs text-gray-400">
                        No transcript segments available for this filter.
                      </div>
                    ) : (
                      filteredTranscript.map((seg) => (
                        <div key={seg.id} className="p-3 hover:bg-dark-900/50 text-xs space-y-1">
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="font-mono text-cyan-400 font-semibold">
                              {formatTime(seg.start, false)} – {formatTime(seg.end, false)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-300 font-semibold flex items-center gap-1">
                              <Users className="w-2.5 h-2.5" />
                              {speakerNames[seg.speakerId] || seg.speakerId}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-dark-800 text-gray-300 uppercase font-mono">
                              {seg.language}
                            </span>
                            <span className="text-gray-500">
                              {Math.round(seg.confidence * 100)}%
                            </span>
                          </div>
                          <p className="text-gray-200 leading-relaxed select-text">{seg.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Item Info & Disk Storage Modal */}
      {infoJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setInfoJob(null)}
        >
          <div
            className="w-full max-w-md bg-dark-900 border border-dark-750 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-12 px-5 border-b border-dark-800 flex items-center justify-between bg-dark-950/60">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Analysis Item Details
                </h3>
              </div>
              <button
                onClick={() => setInfoJob(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-dark-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div>
                <span className="text-[10px] uppercase text-gray-400 block">Title</span>
                <p className="font-bold text-white mt-0.5">{infoJob.title}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-dark-850 border border-dark-800 space-y-2">
                <div className="flex justify-between">
                  <span className="text-gray-400">Space Occupied on Disk:</span>
                  <span className="font-mono font-bold text-cyan-400">
                    {formatBytes(infoJob.diskSizeBytes || 0)}
                    {infoJob.fileCount ? ` (${infoJob.fileCount} files)` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Created At:</span>
                  <span className="font-mono text-gray-200">
                    {new Date(infoJob.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Last Updated:</span>
                  <span className="font-mono text-gray-300">
                    {new Date(infoJob.updatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Duration:</span>
                  <span className="font-mono text-gray-200">
                    {formatTime(infoJob.durationSeconds || 0, false)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Status:</span>
                  <span className="uppercase font-semibold text-emerald-400">
                    {infoJob.status} ({infoJob.overallProgress}%)
                  </span>
                </div>
              </div>

              {infoJob.storagePath && (
                <div>
                  <span className="text-[10px] uppercase text-gray-400 block mb-1">
                    Storage Directory
                  </span>
                  <p className="p-2 rounded-lg bg-dark-850 border border-dark-800 font-mono text-[10px] text-gray-400 break-all">
                    {infoJob.storagePath}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setInfoJob(null)}
                  className="px-4 py-2 rounded-xl bg-dark-800 hover:bg-dark-700 text-gray-200 font-semibold cursor-pointer"
                >
                  Close
                </button>
                <button
                  onClick={async () => {
                    const idToDelete = infoJob.jobId;
                    setInfoJob(null);
                    await deleteAnalysisJob(idToDelete);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Item &amp; Free Space</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
