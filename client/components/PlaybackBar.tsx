import { Pause, Play, RotateCcw, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-react';
import type { StepDetailMode } from '../engine/compactTrace';

export type PlaybackMode = 'auto' | 'step';

interface Props {
  totalSteps: number;
  rawTotalSteps: number;
  currentStep: number;
  currentLine?: number;
  isPlaying: boolean;
  speedMs: number;
  playbackMode: PlaybackMode;
  stepDetail: StepDetailMode;
  onPlaybackModeChange: (mode: PlaybackMode) => void;
  onStepDetailChange: (mode: StepDetailMode) => void;
  onStepChange: (step: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (ms: number) => void;
}

export function PlaybackBar({
  totalSteps,
  rawTotalSteps,
  currentStep,
  currentLine,
  isPlaying,
  speedMs,
  playbackMode,
  stepDetail,
  onPlaybackModeChange,
  onStepDetailChange,
  onStepChange,
  onTogglePlay,
  onSpeedChange,
}: Props) {
  const disabled = totalSteps === 0;
  const maxIdx = Math.max(0, totalSteps - 1);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Auto vs Step-by-Step mode selector */}
        <div
          role="group"
          aria-label="Animation playback mode"
          className="inline-flex rounded-lg border p-0.5"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            aria-pressed={playbackMode === 'auto'}
            onClick={() => onPlaybackModeChange('auto')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              playbackMode === 'auto'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'hover:opacity-80'
            }`}
          >
            Auto
          </button>
          <button
            type="button"
            aria-pressed={playbackMode === 'step'}
            onClick={() => onPlaybackModeChange('step')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              playbackMode === 'step'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'hover:opacity-80'
            }`}
          >
            Step-by-Step
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onStepChange(0)}
            disabled={disabled || currentStep === 0}
            aria-label="Reset to first step"
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onStepChange(Math.max(0, currentStep - 5))}
            disabled={disabled || currentStep === 0}
            aria-label="Jump back 5 steps"
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onStepChange(Math.max(0, currentStep - 1))}
            disabled={disabled || currentStep === 0}
            aria-label="Step backward"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <StepBack className="h-3.5 w-3.5" aria-hidden="true" />
            {playbackMode === 'step' && <span>Prev</span>}
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={disabled}
            aria-label={isPlaying ? 'Pause animation' : 'Play animation'}
            aria-pressed={isPlaying}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Play
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepChange(Math.min(maxIdx, currentStep + 1))}
            disabled={disabled || currentStep >= maxIdx}
            aria-label="Step forward"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {playbackMode === 'step' && <span>Next</span>}
            <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onStepChange(Math.min(maxIdx, currentStep + 5))}
            disabled={disabled || currentStep >= maxIdx}
            aria-label="Jump forward 5 steps"
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center gap-3 min-w-[180px] max-w-md">
        <label htmlFor="step-scrubber" className="font-mono text-xs whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
          Step {totalSteps > 0 ? currentStep + 1 : 0}/{totalSteps}
          {currentLine ? ` · L${currentLine}` : ''}
        </label>
        <input
          id="step-scrubber"
          type="range"
          min={0}
          max={maxIdx}
          value={Math.min(currentStep, maxIdx)}
          disabled={disabled}
          onChange={(e) => onStepChange(Number(e.target.value))}
          className="w-full cursor-pointer"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <label htmlFor="detail-select" className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Steps
          </label>
          <select
            id="detail-select"
            value={stepDetail}
            onChange={(e) => onStepDetailChange(e.target.value as StepDetailMode)}
            title={
              rawTotalSteps > totalSteps
                ? `Showing ${totalSteps} key steps (compacted from ${rawTotalSteps} raw lines)`
                : undefined
            }
            className="rounded-lg border px-2 py-1 text-xs font-medium"
            style={{
              backgroundColor: 'var(--surface-panel)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value="key">Key Steps</option>
            <option value="milestones">Milestones (Compact)</option>
            <option value="all">All Lines</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="speed-select" className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Speed
          </label>
          <select
            id="speed-select"
            value={speedMs}
            onChange={(e) => onSpeedChange(Number(e.target.value))}
            className="rounded-lg border px-2 py-1 text-xs font-medium"
            style={{
              backgroundColor: 'var(--surface-panel)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value={2400}>0.25x (Very Slow)</option>
            <option value={1800}>0.5x (Slow)</option>
            <option value={1200}>1x (Normal)</option>
            <option value={800}>1.5x</option>
            <option value={500}>2x (Fast)</option>
            <option value={250}>4x (Rapid)</option>
          </select>
        </div>
      </div>
    </div>
  );
}
