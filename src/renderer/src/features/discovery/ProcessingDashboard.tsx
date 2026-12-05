import React from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  AlertCircle,
  MinusCircle,
  Pause,
  Play,
  Square,
  RotateCcw,
  Activity,
  Clock,
  Cpu,
} from 'lucide-react';
import { AnalysisProgressEvent } from '../../../../shared/types';
import { formatTime } from '../../utils/time';

interface Props {
  progress: AnalysisProgressEvent;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRetryStage: (stageId?: string) => void;
}

function formatDurationClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}

export const ProcessingDashboard: React.FC<Props> = ({
  progress,
  onPause,
  onResume,
  onCancel,
  onRetryStage,
}) => {
  const isRunning = progress.status === 'running' || progress.status === 'queued';
  const isPaused = progress.status === 'paused';
  const isFailed = progress.status === 'failed';
  const isCompleted = progress.status === 'completed';

  const remainingChunks = Math.max(
    0,
    progress.totalChunks - progress.completedChunks - progress.failedChunks
  );

  return (
    <div className="bg-dark-850 border border-dark-800 rounded-2xl p-5 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-brand-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Livestream Analysis Progress
            </h3>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                isCompleted
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : isFailed
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : isPaused
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
              }`}
            >
              {progress.status}
            </span>
          </div>
          <p className="text-xs text-gray-300 font-medium">{progress.currentOperation}</p>
        </div>

        {/* Job Controls */}
        <div className="flex items-center gap-2">
          {isRunning && (
            <button
              onClick={onPause}
              className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-dark-700 border border-dark-700 text-amber-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          )}
          {(isPaused || progress.status === 'cancelled') && (
            <button
              onClick={onResume}
              className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
          )}
          {isFailed && (
            <button
              onClick={() => onRetryStage()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Failed Stage</span>
            </button>
          )}
          {(isRunning || isPaused) && (
            <button
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg bg-dark-800 hover:bg-rose-950/60 border border-dark-700 hover:border-rose-500/40 text-gray-300 hover:text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div>
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="text-gray-400">
            Current Stage: <strong className="text-white">{progress.stageLabel}</strong>
          </span>
          <span className="font-mono font-bold text-white text-sm">
            {progress.overallProgress}%
          </span>
        </div>
        <div className="h-3 w-full bg-dark-900 rounded-full overflow-hidden p-0.5 border border-dark-700">
          <div
            style={{ width: `${progress.overallProgress}%` }}
            className="h-full bg-gradient-to-r from-brand-600 via-rose-500 to-cyan-400 rounded-full transition-all duration-300"
          />
        </div>
      </div>

      {/* Chunk-Level & Timing Telemetry Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 bg-dark-900 rounded-xl border border-dark-800 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-gray-400 block">
            Chunk Progress
          </span>
          <p className="font-mono font-bold text-white">
            {progress.totalChunks > 0
              ? `${progress.completedChunks} / ${progress.totalChunks} chunks`
              : 'Stage-level operation'}
          </p>
          {progress.totalChunks > 0 && (
            <p className="text-[10px] text-gray-400">
              Remaining: {remainingChunks} • Failed: {progress.failedChunks}
            </p>
          )}
        </div>

        <div className="p-3 bg-dark-900 rounded-xl border border-dark-800 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-gray-400 block">
            Audio Processed
          </span>
          <p className="font-mono font-bold text-cyan-400">
            {formatDurationClock(progress.processedDurationSeconds)} /{' '}
            {formatDurationClock(progress.totalDurationSeconds)}
          </p>
          <p className="text-[10px] text-gray-400">
            {progress.processingSpeed ? `Speed: ${progress.processingSpeed}` : 'Measuring speed...'}
          </p>
        </div>

        <div className="p-3 bg-dark-900 rounded-xl border border-dark-800 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-gray-400 block">
            Active Window / Chunk
          </span>
          <p className="font-mono text-gray-200 truncate">
            {progress.currentChunk || progress.lastCompletedChunk || '—'}
          </p>
          <p className="text-[10px] text-gray-500 truncate">
            Last done: {progress.lastCompletedChunk || '—'}
          </p>
        </div>

        <div className="p-3 bg-dark-900 rounded-xl border border-dark-800 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-gray-400 block">
            Elapsed &amp; ETA
          </span>
          <p className="font-mono font-bold text-gray-200">
            Elapsed: {formatDurationClock(progress.elapsedSeconds)}
          </p>
          <p className="text-[10px] text-amber-300 font-mono">
            {progress.estimatedRemainingSeconds !== null &&
            progress.estimatedRemainingSeconds !== undefined
              ? `ETA: ~${formatDurationClock(progress.estimatedRemainingSeconds)}`
              : 'ETA: Observed after chunk throughput'}
          </p>
        </div>
      </div>

      {/* All 15 Processing Stages */}
      <div>
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2.5">
          Pipeline Stages (15-Stage Local Execution)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {progress.stages.map((st, idx) => {
            const Icon =
              st.status === 'completed'
                ? CheckCircle2
                : st.status === 'running'
                ? Loader2
                : st.status === 'failed'
                ? AlertCircle
                : st.status === 'skipped'
                ? MinusCircle
                : Circle;
            const colorClass =
              st.status === 'completed'
                ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5'
                : st.status === 'running'
                ? 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10'
                : st.status === 'failed'
                ? 'text-rose-400 border-rose-500/30 bg-rose-500/10'
                : st.status === 'skipped'
                ? 'text-gray-500 border-dark-800 bg-dark-900/40'
                : 'text-gray-400 border-dark-800 bg-dark-900/60';

            return (
              <div
                key={st.id}
                className={`px-3 py-2 rounded-xl border text-[11px] flex items-start justify-between gap-2 ${colorClass}`}
              >
                <div className="flex items-start gap-2 overflow-hidden">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                      st.status === 'running' ? 'animate-spin' : ''
                    }`}
                  />
                  <div className="overflow-hidden">
                    <div className="font-semibold truncate">
                      {idx + 1}. {st.label}
                    </div>
                    {st.total_chunks > 0 && (
                      <div className="text-[10px] font-mono opacity-80">
                        {st.completed_chunks}/{st.total_chunks} chunks
                      </div>
                    )}
                    {st.status === 'failed' && st.error && (
                      <div className="text-[10px] text-rose-300 truncate" title={st.error}>
                        {st.error}
                      </div>
                    )}
                    {st.status === 'skipped' && st.current_operation && (
                      <div className="text-[10px] text-gray-500 truncate">
                        {st.current_operation}
                      </div>
                    )}
                  </div>
                </div>
                {st.status === 'failed' && (
                  <button
                    onClick={() => onRetryStage(st.id)}
                    className="text-[10px] underline text-amber-300 shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {progress.error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-rose-200">Stage Error</p>
            <p className="mt-0.5">{progress.error}</p>
          </div>
        </div>
      )}
    </div>
  );
};
