import { motion } from 'framer-motion';
import type { GridModel } from '../../types/trace';

interface Props {
  model: GridModel;
  speedMs?: number;
}

export function GridVisualizer({ model, speedMs = 1200 }: Props) {
  const { name, rows, activeCell, changedCells, readCells } = model;
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const animDuration = Math.min(0.35, Math.max(0.14, (speedMs / 1000) * 0.4));

  const changedSet = new Set(changedCells.map(([r, c]) => `${r}:${c}`));
  const readSet = new Set(readCells.map(([r, c]) => `${r}:${c}`));
  const activeKey = activeCell ? `${activeCell[0]}:${activeCell[1]}` : null;

  return (
    <section
      aria-label={`Grid ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
            2D Grid / DP Table
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          {rows.length} × {maxCols}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1 font-mono text-xs">
          <thead>
            <tr>
              <th className="px-1.5 py-0.5 text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }} />
              {Array.from({ length: maxCols }, (_, cIdx) => (
                <th
                  key={`c-${cIdx}`}
                  className="px-2 py-0.5 text-center text-[10px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  [{cIdx}]
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={`r-${rIdx}`}>
                <th
                  scope="row"
                  className="pr-1.5 text-right text-[10px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  [{rIdx}]
                </th>
                {Array.from({ length: maxCols }, (_, cIdx) => {
                  const key = `${rIdx}:${cIdx}`;
                  const hasCell = cIdx < row.length;
                  const val = hasCell ? row[cIdx] : null;
                  const isChanged = changedSet.has(key);
                  const isActive = activeKey === key;
                  const isRead = readSet.has(key);

                  let cellCls = '';
                  if (isChanged) {
                    cellCls = 'border-emerald-500 bg-emerald-500/20 font-bold text-emerald-800 dark:text-emerald-200';
                  } else if (isActive) {
                    cellCls = 'border-indigo-500 bg-indigo-500/20 font-bold text-indigo-800 dark:text-indigo-200';
                  } else if (isRead) {
                    cellCls = 'border-sky-500 bg-sky-500/15';
                  }

                  return (
                    <td key={key} className="p-0">
                      <motion.div
                        layout
                        animate={{ scale: isChanged || isActive ? 1.04 : 1 }}
                        transition={{ duration: animDuration }}
                        className={`flex h-9 min-w-[40px] items-center justify-center rounded-md border px-2 ${cellCls}`}
                        style={
                          !isChanged && !isActive && !isRead
                            ? {
                                backgroundColor: hasCell ? 'var(--surface-muted)' : 'transparent',
                                borderColor: 'var(--border-subtle)',
                                opacity: hasCell ? 1 : 0.35,
                              }
                            : undefined
                        }
                      >
                        {hasCell ? String(val) : ''}
                      </motion.div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

