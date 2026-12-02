import { LayoutGroup, motion } from 'framer-motion';
import type { ArrayModel } from '../../types/trace';
import { SlidingWindowBackdrop, SlidingWindowBracket } from './SlidingWindowBracket';

interface Props {
  model: ArrayModel;
  speedMs?: number;
}

const SLOT_WIDTH = 56;
const SLOT_GAP = 10;

export function ArrayVisualizer({ model, speedMs = 1200 }: Props) {
  const {
    name,
    values,
    itemIds,
    pointers,
    highlights,
    comparedIndices,
    comparePair,
    swappedIndices,
    writtenIndex,
    windowRange = null,
  } = model;

  const numericValues = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const allNumeric = values.length > 0 && numericValues.length === values.length;
  const maxVal = allNumeric ? Math.max(...numericValues.map((v) => Math.abs(v)), 1) : 1;

  const animDuration = Math.min(0.45, Math.max(0.18, (speedMs / 1000) * 0.55));

  const pointersByIndex = new Map<number, string[]>();
  for (const p of pointers) {
    const list = pointersByIndex.get(p.index) || [];
    list.push(p.name);
    pointersByIndex.set(p.index, list);
  }

  const arcPair = swappedIndices ?? comparePair;
  const arcIsSwap = swappedIndices !== null;
  const totalRowWidth = Math.max(120, values.length * SLOT_WIDTH + Math.max(0, values.length - 1) * SLOT_GAP);

  const getCenterX = (idx: number) => idx * (SLOT_WIDTH + SLOT_GAP) + SLOT_WIDTH / 2;

  return (
    <section
      aria-label={`Array ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
            Array
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            length {values.length}
          </span>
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
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Swap
          </span>
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Update
          </span>
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Pointer
          </span>
        </div>
      </div>

      {values.length === 0 ? (
        <div className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Empty array []
        </div>
      ) : (
        <LayoutGroup id={`arr-${model.id}-${name}`}>
          <div className="overflow-x-auto pb-2">
            <div className="mx-auto flex flex-col items-center" style={{ width: `${totalRowWidth}px` }}>
              {/* Overhead comparison / swap arrow lane */}
              <div className="relative h-11 w-full">
                {arcPair && (
                  <svg
                    aria-hidden="true"
                    width={totalRowWidth}
                    height={44}
                    className="overflow-visible block"
                  >
                    <defs>
                      <marker
                        id={`arc-arrow-${model.id}`}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path
                          d="M 0 1 L 10 5 L 0 9 z"
                          fill={arcIsSwap ? '#f59e0b' : '#0ea5e9'}
                        />
                      </marker>
                    </defs>
                    {(() => {
                      const [a, b] = arcPair;
                      const x1 = getCenterX(a);
                      const x2 = getCenterX(b);
                      const midX = (x1 + x2) / 2;
                      const curveY = 6;
                      return (
                        <g>
                          <motion.path
                            initial={{ pathLength: 0.2, opacity: 0.5 }}
                            animate={{ pathLength: 1, opacity: 1 }}
                            transition={{ duration: animDuration, ease: 'easeOut' }}
                            d={`M ${x1} 38 Q ${midX} ${curveY} ${x2} 38`}
                            fill="none"
                            stroke={arcIsSwap ? '#f59e0b' : '#0ea5e9'}
                            strokeWidth={2.25}
                            markerEnd={`url(#arc-arrow-${model.id})`}
                            markerStart={arcIsSwap ? `url(#arc-arrow-${model.id})` : undefined}
                          />
                          <rect
                            x={midX - 28}
                            y={2}
                            width={56}
                            height={16}
                            rx={8}
                            fill={arcIsSwap ? '#f59e0b' : '#0ea5e9'}
                          />
                          <text
                            x={midX}
                            y={13}
                            textAnchor="middle"
                            className="fill-white font-mono text-[9px] font-bold uppercase"
                          >
                            {arcIsSwap ? 'SWAP' : 'COMPARE'}
                          </text>
                        </g>
                      );
                    })()}
                  </svg>
                )}
              </div>

              {/* Array Bars / Boxes + Sliding Window Backdrop */}
              <div className="relative flex items-end" style={{ gap: `${SLOT_GAP}px` }}>
                <SlidingWindowBackdrop
                  windowRange={windowRange}
                  slotWidth={SLOT_WIDTH}
                  slotGap={SLOT_GAP}
                  itemCount={values.length}
                  animDuration={animDuration}
                />
                {values.map((val, idx) => {
                  const isSwapped =
                    swappedIndices !== null &&
                    (swappedIndices[0] === idx || swappedIndices[1] === idx);
                  const isWritten = writtenIndex === idx;
                  const isCompared = comparedIndices.includes(idx);
                  const isHighlighted = highlights.includes(idx);
                  const inWindow =
                    windowRange !== null && idx >= windowRange[0] && idx <= windowRange[1];
                  const ptrs = pointersByIndex.get(idx) || [];

                  // Minimum 44px height guarantees text is never clipped even for 0 or tiny values
                  const barHeight = allNumeric
                    ? Math.round(44 + (Math.abs(Number(val)) / maxVal) * 96)
                    : 52;

                  let borderClass = 'border-slate-300 dark:border-slate-700';
                  let bgClass = 'bg-slate-100 dark:bg-slate-800/80';
                  let badgeLabel: string | null = null;

                  if (isSwapped) {
                    borderClass = 'border-amber-500';
                    bgClass = 'bg-amber-500/20';
                  } else if (isWritten) {
                    borderClass = 'border-emerald-500';
                    bgClass = 'bg-emerald-500/20';
                    badgeLabel = 'WRITE';
                  } else if (isCompared) {
                    borderClass = 'border-sky-500';
                    bgClass = 'bg-sky-500/20';
                    if (!arcPair) badgeLabel = 'CHECK';
                  } else if (isHighlighted) {
                    borderClass = 'border-indigo-500';
                    bgClass = 'bg-indigo-500/20';
                  } else if (inWindow) {
                    borderClass = 'border-violet-400/80';
                    bgClass = 'bg-violet-500/10';
                  }

                  return (
                    <div
                      key={idx}
                      className="flex flex-col items-center gap-1.5"
                      style={{ width: `${SLOT_WIDTH}px` }}
                    >
                      <div className="flex h-5 items-center justify-center">
                        {badgeLabel && (
                          <motion.span
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: animDuration * 0.7 }}
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold text-white ${
                              isWritten ? 'bg-emerald-600' : 'bg-sky-600'
                            }`}
                          >
                            {badgeLabel} ↓
                          </motion.span>
                        )}
                      </div>

                      <motion.div
                        layoutId={itemIds[idx]}
                        layout
                        initial={false}
                        animate={{
                          height: barHeight,
                          scale: isSwapped || isWritten || isCompared ? 1.04 : 1,
                        }}
                        style={{ minHeight: '44px' }}
                        transition={{
                          layout: { type: 'spring', stiffness: 220, damping: 26 },
                          height: { duration: animDuration, ease: 'easeInOut' },
                          scale: { duration: animDuration * 0.6 },
                        }}
                        className={`flex w-full items-center justify-center rounded-lg border-2 px-1 py-1.5 font-mono text-sm font-bold leading-none transition-colors ${borderClass} ${bgClass}`}
                      >
                        <span className="truncate max-w-full">{String(val)}</span>
                      </motion.div>

                      <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        [{idx}]
                      </span>

                      <div className="flex min-h-[24px] flex-wrap justify-center gap-1">
                        {ptrs.map((p) => (
                          <motion.span
                            key={p}
                            layoutId={`ptr-${model.id}-${name}-${p}`}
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

              <SlidingWindowBracket
                windowRange={windowRange}
                slotWidth={SLOT_WIDTH}
                slotGap={SLOT_GAP}
                itemCount={values.length}
                animDuration={animDuration}
              />
            </div>
          </div>
        </LayoutGroup>
      )}
    </section>
  );
}
