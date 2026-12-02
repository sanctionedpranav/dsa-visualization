import { AnimatePresence, motion } from 'framer-motion';
import type { QueueModel } from '../../types/trace';

interface Props {
  model: QueueModel;
  speedMs?: number;
}

export function QueueVisualizer({ model, speedMs = 1200 }: Props) {
  const { name, items, op } = model;
  const animDuration = Math.min(0.4, Math.max(0.16, (speedMs / 1000) * 0.5));

  return (
    <section
      aria-label={`Queue ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-teal-500/15 px-2 py-0.5 text-xs font-semibold text-teal-700 dark:text-teal-300">
            Queue (FIFO)
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            size {items.length}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {op === 'enqueue' && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-300">
              ENQUEUE →
            </span>
          )}
          {op === 'dequeue' && (
            <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 font-mono font-semibold text-rose-700 dark:text-rose-300">
              ← DEQUEUE
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto py-2">
        <div className="flex items-center justify-center gap-3 min-w-max px-2">
          <span className="font-mono text-[11px] font-semibold text-teal-600 dark:text-teal-300">
            ← FRONT
          </span>

          <div
            className="flex min-h-[64px] min-w-[240px] items-center gap-2 rounded-lg border-y-2 px-3 py-2"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--surface-muted)',
            }}
          >
            {items.length === 0 ? (
              <span className="mx-auto font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                Empty queue
              </span>
            ) : (
              <AnimatePresence initial={false}>
                {items.map((item, idx) => {
                  const isFront = idx === 0;
                  const isRear = idx === items.length - 1;
                  return (
                    <motion.div
                      key={`${idx}-${String(item)}`}
                      layout
                      initial={{ opacity: 0, x: 20, scale: 0.92 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -20, scale: 0.92 }}
                      transition={{ duration: animDuration, ease: 'easeOut' }}
                      className={`flex min-w-[52px] flex-col items-center rounded-lg border-2 px-2.5 py-1.5 font-mono text-sm font-bold ${
                        isFront
                          ? 'border-teal-500 bg-teal-500/20'
                          : isRear
                            ? 'border-indigo-500 bg-indigo-500/15'
                            : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                      }`}
                    >
                      <span>{String(item)}</span>
                      <span className="text-[9px] font-normal" style={{ color: 'var(--text-secondary)' }}>
                        {isFront && isRear ? 'front/rear' : isFront ? 'front' : isRear ? 'rear' : `[${idx}]`}
                      </span>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            )}
          </div>

          <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
            REAR ←
          </span>
        </div>
      </div>
    </section>
  );
}

