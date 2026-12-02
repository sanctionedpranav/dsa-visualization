import { LayoutGroup, motion } from 'framer-motion';
import type { StringModel } from '../../types/trace';
import { SlidingWindowBackdrop, SlidingWindowBracket } from './SlidingWindowBracket';

interface Props {
  model: StringModel;
  speedMs?: number;
}

const CHAR_WIDTH = 46;
const CHAR_GAP = 8;

export function StringVisualizer({ model, speedMs = 1200 }: Props) {
  const {
    name,
    chars,
    pointers,
    highlights,
    comparePair,
    writtenIndex,
    windowRange,
    fullValue,
  } = model;

  const animDuration = Math.min(0.45, Math.max(0.18, (speedMs / 1000) * 0.55));

  const pointersByIndex = new Map<number, string[]>();
  for (const p of pointers) {
    const list = pointersByIndex.get(p.index) || [];
    list.push(p.name);
    pointersByIndex.set(p.index, list);
  }

  const totalRowWidth = Math.max(
    120,
    chars.length * CHAR_WIDTH + Math.max(0, chars.length - 1) * CHAR_GAP
  );
  const getCenterX = (idx: number) => idx * (CHAR_WIDTH + CHAR_GAP) + CHAR_WIDTH / 2;

  return (
    <section
      aria-label={`String ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-md bg-pink-500/15 px-2 py-0.5 text-xs font-semibold text-pink-700 dark:text-pink-300">
            String
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            len {chars.length}
          </span>
          <code
            className="truncate max-w-[180px] rounded px-1.5 py-0.5 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
          >
            {JSON.stringify(fullValue)}
          </code>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {windowRange && (
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
              <span className="h-2.5 w-2.5 rounded-sm bg-violet-500" /> Window
            </span>
          )}
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Compare
          </span>
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Write
          </span>
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Pointer
          </span>
        </div>
      </div>

      {chars.length === 0 ? (
        <div className="py-5 text-center font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          Empty string ""
        </div>
      ) : (
        <LayoutGroup id={`str-${model.id}-${name}`}>
          <div className="overflow-x-auto pb-1">
            <div className="mx-auto flex flex-col items-center" style={{ width: `${totalRowWidth}px` }}>
              {/* Comparison arc or sliding-window bracket lane */}
              <div className="relative h-10 w-full">
                {comparePair && (
                  <svg
                    aria-hidden="true"
                    width={totalRowWidth}
                    height={40}
                    className="block overflow-visible"
                  >
                    <defs>
                      <marker
                        id={`str-cmp-${model.id}`}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#0ea5e9" />
                      </marker>
                    </defs>
                    {(() => {
                      const [a, b] = comparePair;
                      const x1 = getCenterX(a);
                      const x2 = getCenterX(b);
                      const midX = (x1 + x2) / 2;
                      return (
                        <g>
                          <motion.path
                            initial={{ pathLength: 0.2, opacity: 0.5 }}
                            animate={{ pathLength: 1, opacity: 1 }}
                            transition={{ duration: animDuration, ease: 'easeOut' }}
                            d={`M ${x1} 36 Q ${midX} 6 ${x2} 36`}
                            fill="none"
                            stroke="#0ea5e9"
                            strokeWidth={2.25}
                            markerEnd={`url(#str-cmp-${model.id})`}
                            markerStart={`url(#str-cmp-${model.id})`}
                          />
                          <rect x={midX - 28} y={2} width={56} height={15} rx={7.5} fill="#0ea5e9" />
                          <text
                            x={midX}
                            y={12}
                            textAnchor="middle"
                            className="fill-white font-mono text-[9px] font-bold uppercase"
                          >
                            COMPARE
                          </text>
                        </g>
                      );
                    })()}
                  </svg>
                )}

                {!comparePair && windowRange && (
                  (() => {
                    const [lo, hi] = windowRange;
                    const leftPx = lo * (CHAR_WIDTH + CHAR_GAP);
                    const widthPx = (hi - lo + 1) * CHAR_WIDTH + (hi - lo) * CHAR_GAP;
                    return (
                      <motion.div
                        aria-label={`Sliding window [${lo}..${hi}]`}
                        initial={false}
                        animate={{ left: leftPx, width: widthPx }}
                        transition={{ duration: animDuration * 0.7 }}
                        className="absolute bottom-1 flex h-6 items-center justify-center rounded-t-lg border-x-2 border-t-2 border-violet-500/70 bg-violet-500/10 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300"
                      >
                        window [{lo}..{hi}]
                      </motion.div>
                    );
                  })()
                )}
              </div>

              {/* Character Tiles + Sliding Window Backdrop */}
              <div className="relative flex items-center" style={{ gap: `${CHAR_GAP}px` }}>
                <SlidingWindowBackdrop
                  windowRange={windowRange}
                  slotWidth={CHAR_WIDTH}
                  slotGap={CHAR_GAP}
                  itemCount={chars.length}
                  animDuration={animDuration}
                />
                {chars.map((ch, idx) => {
                  const isWritten = writtenIndex === idx;
                  const isCompared =
                    comparePair !== null && (comparePair[0] === idx || comparePair[1] === idx);
                  const inWindow =
                    windowRange !== null && idx >= windowRange[0] && idx <= windowRange[1];
                  const isHighlighted = highlights.includes(idx);
                  const ptrs = pointersByIndex.get(idx) || [];

                  let borderClass = 'border-slate-300 dark:border-slate-700';
                  let bgClass = 'bg-slate-100 dark:bg-slate-800/80';
                  if (isWritten) {
                    borderClass = 'border-emerald-500';
                    bgClass = 'bg-emerald-500/20';
                  } else if (isCompared) {
                    borderClass = 'border-sky-500';
                    bgClass = 'bg-sky-500/20';
                  } else if (isHighlighted) {
                    borderClass = 'border-indigo-500';
                    bgClass = 'bg-indigo-500/20';
                  } else if (inWindow) {
                    borderClass = 'border-violet-400/80';
                    bgClass = 'bg-violet-500/10';
                  }

                  const displayChar = ch === ' ' ? '␣' : ch;

                  return (
                    <div
                      key={idx}
                      className="flex flex-col items-center gap-1"
                      style={{ width: `${CHAR_WIDTH}px` }}
                    >
                      <motion.div
                        animate={{ scale: isWritten || isCompared || isHighlighted ? 1.06 : 1 }}
                        transition={{ duration: animDuration * 0.6 }}
                        style={{ minHeight: '46px' }}
                        className={`flex h-11 w-full items-center justify-center rounded-lg border-2 font-mono text-base font-bold transition-colors ${borderClass} ${bgClass}`}
                      >
                        <span className={ch === ' ' ? 'opacity-50' : undefined}>{displayChar}</span>
                      </motion.div>

                      <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                        [{idx}]
                      </span>

                      <div className="flex min-h-[22px] flex-wrap justify-center gap-1">
                        {ptrs.map((p) => (
                          <motion.span
                            key={p}
                            layoutId={`strptr-${model.id}-${name}-${p}`}
                            transition={{ type: 'spring', stiffness: 240, damping: 26 }}
                            className="rounded bg-indigo-600 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white shadow-xs"
                          >
                            ↑ {p}
                          </motion.span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {comparePair && (
                <SlidingWindowBracket
                  windowRange={windowRange}
                  slotWidth={CHAR_WIDTH}
                  slotGap={CHAR_GAP}
                  itemCount={chars.length}
                  animDuration={animDuration}
                />
              )}
            </div>
          </div>
        </LayoutGroup>
      )}
    </section>
  );
}

