import { AnimatePresence, motion } from 'framer-motion';
import type { StackModel } from '../../types/trace';

interface Props {
  model: StackModel;
  speedMs?: number;
}

export function StackVisualizer({ model, speedMs = 1200 }: Props) {
  const { name, items, op } = model;
  const animDuration = Math.min(0.4, Math.max(0.16, (speedMs / 1000) * 0.5));

  return (
    <section
      aria-label={`Stack ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-purple-500/15 px-2 py-0.5 text-xs font-semibold text-purple-700 dark:text-purple-300">
            Stack (LIFO)
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            size {items.length}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {op === 'push' && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-300">
              PUSH ↑
            </span>
          )}
          {op === 'pop' && (
            <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 font-mono font-semibold text-rose-700 dark:text-rose-300">
              POP ↓
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center py-2">
        <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[11px] font-semibold text-purple-600 dark:text-purple-300">
          <span>TOP ↓</span>
        </div>

        <div
          className="flex min-h-[140px] w-48 flex-col-reverse items-stretch justify-start gap-1.5 rounded-b-xl border-x-2 border-b-2 px-3 pb-3 pt-2"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--surface-muted)',
          }}
        >
          {items.length === 0 ? (
            <div className="my-auto text-center font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
              Empty stack
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {items.map((item, idx) => {
                const isTop = idx === items.length - 1;
                return (
                  <motion.div
                    key={`${idx}-${String(item)}`}
                    layout
                    initial={{ opacity: 0, y: -18, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -18, scale: 0.94 }}
                    transition={{ duration: animDuration, ease: 'easeOut' }}
                    className={`flex items-center justify-between rounded-lg border-2 px-3 py-1.5 font-mono text-sm font-bold ${
                      isTop
                        ? 'border-purple-500 bg-purple-500/20'
                        : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{String(item)}</span>
                    <span className="text-[10px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                      {isTop ? 'top' : `[${idx}]`}
                    </span>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      </div>
    </section>
  );
}

