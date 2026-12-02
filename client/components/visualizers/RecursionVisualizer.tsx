import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { RecursionModel } from '../../types/trace';

interface Props {
  model: RecursionModel;
  speedMs?: number;
}

export function RecursionVisualizer({ model, speedMs = 1200 }: Props) {
  const { frames, hasRecursion, op, phase, maxDepth } = model;
  const animDuration = Math.min(0.4, Math.max(0.16, (speedMs / 1000) * 0.5));
  const isBuilding = phase === 'building';
  const depthPct = Math.min(100, Math.round((frames.length / Math.max(maxDepth, 1)) * 100));

  return (
    <section
      aria-label="Call Stack"
      className="rounded-xl border p-3.5 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-md bg-purple-500/15 px-2 py-0.5 text-xs font-semibold text-purple-700 dark:text-purple-300">
          {hasRecursion ? 'Recursion Call Stack' : 'Call Stack (LIFO)'}
        </span>
        <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          Depth {frames.length} / {maxDepth}
        </span>
      </div>

      {/* Explicit Building vs Falling Banner */}
      <motion.div
        key={phase}
        initial={{ opacity: 0.65, y: isBuilding ? 4 : -4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: animDuration * 0.6 }}
        className={`mb-2.5 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
          isBuilding
            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
            : 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          {isBuilding ? (
            <ArrowUp className="h-4 w-4 animate-bounce" aria-hidden="true" />
          ) : (
            <ArrowDown className="h-4 w-4 animate-bounce" aria-hidden="true" />
          )}
          {isBuilding ? 'STACK BUILDING ↑' : 'STACK FALLING ↓'}
        </span>
        <span className="font-mono text-[10px] font-semibold opacity-90">
          {isBuilding ? 'Pushing frames' : 'Unwinding / Returning'}
        </span>
      </motion.div>

      {/* Depth Bar */}
      <div
        className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--surface-muted)' }}
      >
        <motion.div
          className={`h-full ${isBuilding ? 'bg-emerald-500' : 'bg-amber-500'}`}
          animate={{ width: `${depthPct}%` }}
          transition={{ duration: animDuration * 0.7 }}
        />
      </div>

      <div className="flex flex-col items-center">
        <div
          className="mb-1 font-mono text-[10px] font-semibold"
          style={{ color: isBuilding ? '#10b981' : '#f59e0b' }}
        >
          {isBuilding ? 'TOP (Growing ↑)' : 'TOP (Popping ↓)'}
        </div>

        <div
          className={`flex min-h-[92px] max-h-[360px] w-full flex-col-reverse items-stretch justify-start gap-1 overflow-y-auto rounded-b-xl border-x-2 border-b-2 px-2 pb-2 pt-1.5 ${
            isBuilding
              ? 'border-emerald-500/40'
              : 'border-amber-500/40'
          }`}
          style={{
            backgroundColor: 'var(--surface-muted)',
          }}
        >
          <AnimatePresence initial={false}>
            {frames.map((fr) => (
              <motion.div
                key={`${fr.depth}-${fr.fn}`}
                layout
                initial={{ opacity: 0, y: -14, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -14, scale: 0.95 }}
                transition={{ duration: animDuration, ease: 'easeOut' }}
                className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] ${
                  fr.isActive
                    ? isBuilding
                      ? 'border-emerald-500 bg-emerald-500/20 font-bold'
                      : 'border-amber-500 bg-amber-500/20 font-bold'
                    : fr.isRecursive
                      ? 'border-purple-400/60 bg-purple-500/10'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1">
                  <span className="shrink-0 font-bold">{fr.fn}</span>
                  <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                    ({fr.summary})
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {fr.isActive && op === 'push' && (
                    <span className="rounded bg-emerald-600 px-1 py-0.5 text-[9px] font-bold text-white">
                      +PUSH
                    </span>
                  )}
                  {fr.isActive && !isBuilding && (
                    <span className="rounded bg-amber-600 px-1 py-0.5 text-[9px] font-bold text-white">
                      ↩RET
                    </span>
                  )}
                  <span
                    className="rounded px-1 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: 'var(--surface-panel)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    #{fr.depth}
                  </span>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
