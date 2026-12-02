import { AnimatePresence, motion } from 'framer-motion';
import type { HashMapModel, HashSetModel } from '../../types/trace';

interface MapProps {
  model: HashMapModel;
  speedMs?: number;
}

export function HashMapVisualizer({ model, speedMs = 1200 }: MapProps) {
  const { name, typeName, entries } = model;
  const animDuration = Math.min(0.4, Math.max(0.15, (speedMs / 1000) * 0.45));

  return (
    <section
      aria-label={`HashMap ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
            {typeName || 'HashMap'}
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {entries.length === 0 ? (
        <div
          className="rounded-lg border border-dashed px-3 py-3 text-center font-mono text-xs"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Empty map
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <AnimatePresence initial={false}>
            {entries.map((entry) => (
              <motion.div
                key={entry.key}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: animDuration }}
                className={`inline-flex items-center overflow-hidden rounded-lg border font-mono text-xs ${
                  entry.isNew
                    ? 'border-emerald-500 bg-emerald-500/15'
                    : entry.changed
                      ? 'border-amber-500 bg-amber-500/15'
                      : ''
                }`}
                style={
                  !entry.isNew && !entry.changed
                    ? {
                        backgroundColor: 'var(--surface-muted)',
                        borderColor: 'var(--border-subtle)',
                      }
                    : undefined
                }
              >
                <span className="border-r px-2.5 py-1.5 font-semibold text-indigo-600 dark:text-indigo-300" style={{ borderColor: 'var(--border-subtle)' }}>
                  {entry.key}
                </span>
                <span className="px-2 text-[11px]" style={{ color: 'var(--text-secondary)' }} aria-hidden="true">
                  →
                </span>
                <span className="px-2.5 py-1.5 font-bold">{entry.value}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

interface SetProps {
  model: HashSetModel;
  speedMs?: number;
}

export function HashSetVisualizer({ model, speedMs = 1200 }: SetProps) {
  const { name, typeName, items } = model;
  const animDuration = Math.min(0.4, Math.max(0.15, (speedMs / 1000) * 0.45));

  return (
    <section
      aria-label={`HashSet ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
            {typeName || 'HashSet'}
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          {items.length} {items.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {items.length === 0 ? (
        <div
          className="rounded-lg border border-dashed px-3 py-3 text-center font-mono text-xs"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Empty set
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <motion.span
                key={item.value}
                layout
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.88 }}
                transition={{ duration: animDuration }}
                className={`inline-flex items-center rounded-full border px-3 py-1 font-mono text-xs font-semibold ${
                  item.isNew ? 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200' : ''
                }`}
                style={
                  !item.isNew
                    ? {
                        backgroundColor: 'var(--surface-muted)',
                        borderColor: 'var(--border-subtle)',
                      }
                    : undefined
                }
              >
                {item.value}
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

