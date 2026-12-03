import { motion } from 'framer-motion';
import type { LinkedListModel } from '../../types/trace';
import { ZoomPanControls, ZoomPanViewport, useZoomPan } from './ZoomPanControls';

interface Props {
  model: LinkedListModel;
}

export function LinkedListVisualizer({ model }: Props) {
  const { name, nodes, hasCycle, variant } = model;
  const isDoubly = variant === 'doubly' || nodes.some((n) => n.prevId !== null);

  const zoomPan = useZoomPan(true);
  const { fitToView, zoom } = zoomPan;

  const nodeWidth = isDoubly ? 112 : 86;
  const nodeHeight = 46;
  const gap = isDoubly ? 58 : 46;
  const padLeft = isDoubly ? 64 : 24;
  const topPad = 42;
  const totalWidth = Math.max(360, padLeft + nodes.length * (nodeWidth + gap) + 56);

  const indexById = new Map<string, number>();
  nodes.forEach((n, idx) => indexById.set(n.id, idx));

  const hasForwardSkip = nodes.some((n, idx) => {
    const nextIdx = n.nextId ? indexById.get(n.nextId) : undefined;
    return nextIdx !== undefined && nextIdx > idx + 1;
  });
  const hasPrevSkip =
    isDoubly &&
    nodes.some((n, idx) => {
      const prevIdx = n.prevId ? indexById.get(n.prevId) : undefined;
      return prevIdx !== undefined && prevIdx !== idx - 1;
    });
  const svgHeight = hasCycle || hasForwardSkip || hasPrevSkip ? 182 : 136;

  const nextLaneY = isDoubly ? nodeHeight * 0.34 : nodeHeight / 2;
  const prevLaneY = nodeHeight * 0.68;

  return (
    <section
      aria-label={`Linked List ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
              isDoubly
                ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
            }`}
          >
            {isDoubly ? 'Doubly Linked List' : 'Singly Linked List'}
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
          {isDoubly && (
            <div className="flex items-center gap-2.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1">
                <span className="font-mono font-bold text-slate-500">→</span> next
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="font-mono font-bold text-violet-500">←</span> prev
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasCycle && (
            <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-600 dark:text-rose-300">
              Cycle detected
            </span>
          )}
          <ZoomPanControls state={zoomPan} />
        </div>
      </div>

      <ZoomPanViewport state={zoomPan} maxHeightClass="max-h-[300px]">
        <svg
          role="img"
          aria-label={`${isDoubly ? 'Doubly linked list' : 'Linked list'} ${name} with ${nodes.length} nodes`}
          viewBox={`0 0 ${totalWidth} ${svgHeight}`}
          preserveAspectRatio="xMinYMid meet"
          width={fitToView ? undefined : Math.round(totalWidth * zoom)}
          height={fitToView ? undefined : Math.round(svgHeight * zoom)}
          style={fitToView ? { width: '100%', height: 'auto', maxWidth: `${totalWidth}px`, maxHeight: '220px' } : undefined}
          className="block"
        >
          <title>{`${isDoubly ? 'Doubly linked list' : 'Linked list'} ${name}`}</title>
          <defs>
            <marker
              id={`arrow-${model.id}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" className="text-slate-400" />
            </marker>
            <marker
              id={`prev-arrow-${model.id}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#8b5cf6" />
            </marker>
          </defs>

          {nodes.map((node, idx) => {
            const x = padLeft + idx * (nodeWidth + gap);
            const y = topPad;
            const nextIdx = node.nextId ? indexById.get(node.nextId) : undefined;
            const prevIdx = node.prevId ? indexById.get(node.prevId) : undefined;

            return (
              <g key={node.id}>
                {/* Leading NULL ← for Doubly Linked List head (prev == null) */}
                {isDoubly && idx === 0 && node.prevId === null && (
                  <g>
                    <line
                      x1={x}
                      y1={y + prevLaneY}
                      x2={x - 22}
                      y2={y + prevLaneY}
                      className="stroke-violet-500/80"
                      strokeWidth={1.75}
                      markerEnd={`url(#prev-arrow-${model.id})`}
                    />
                    <text
                      x={x - 27}
                      y={y + prevLaneY + 4}
                      textAnchor="end"
                      className="fill-violet-500 font-mono text-[11px] font-semibold"
                    >
                      NULL
                    </text>
                  </g>
                )}

                {/* Pointer labels above node */}
                {node.pointers.length > 0 && (() => {
                  const label = node.pointers.join(', ');
                  const badgeW = Math.max(36, label.length * 7 + 16);
                  return (
                    <g transform={`translate(${x + nodeWidth / 2}, ${y - 26})`}>
                      <rect
                        data-ll-ptr="true"
                        x={-badgeW / 2}
                        y={0}
                        width={badgeW}
                        height={18}
                        rx={5}
                        className="fill-indigo-500/15 stroke-indigo-400/50 dark:fill-indigo-500/25 dark:stroke-indigo-400/40"
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={12.5}
                        textAnchor="middle"
                        className="fill-indigo-700 dark:fill-indigo-200 font-mono text-[11px] font-semibold"
                      >
                        {label}
                      </text>
                      <line
                        x1={0}
                        y1={18}
                        x2={0}
                        y2={24}
                        className="stroke-indigo-400"
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                })()}

                {/* Node box */}
                <motion.g
                  initial={false}
                  animate={{ x, y }}
                  transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                >
                  <rect
                    data-ll-node="true"
                    width={nodeWidth}
                    height={nodeHeight}
                    rx={10}
                    className={
                      node.highlighted
                        ? 'fill-indigo-500/15 stroke-indigo-500'
                        : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600'
                    }
                    strokeWidth={2}
                  />

                  {isDoubly ? (
                    <>
                      {/* 3 compartments: [ • prev | val | next • ] */}
                      <line
                        x1={nodeWidth * 0.24}
                        y1={0}
                        x2={nodeWidth * 0.24}
                        y2={nodeHeight}
                        className="stroke-slate-300 dark:stroke-slate-600"
                        strokeWidth={1}
                      />
                      <line
                        x1={nodeWidth * 0.76}
                        y1={0}
                        x2={nodeWidth * 0.76}
                        y2={nodeHeight}
                        className="stroke-slate-300 dark:stroke-slate-600"
                        strokeWidth={1}
                      />
                      <circle
                        cx={nodeWidth * 0.12}
                        cy={prevLaneY}
                        r={3.5}
                        className={node.prevId ? 'fill-violet-500' : 'fill-slate-400/60'}
                      />
                      <text
                        x={nodeWidth * 0.5}
                        y={nodeHeight / 2 + 5}
                        textAnchor="middle"
                        className="fill-current font-mono text-sm font-semibold"
                      >
                        {node.value}
                      </text>
                      <circle
                        cx={nodeWidth * 0.88}
                        cy={nextLaneY}
                        r={3.5}
                        className={node.nextId ? 'fill-slate-500 dark:fill-slate-300' : 'fill-slate-400/60'}
                      />
                    </>
                  ) : (
                    <>
                      {/* 2 compartments: [ val | next • ] */}
                      <line
                        x1={nodeWidth * 0.65}
                        y1={0}
                        x2={nodeWidth * 0.65}
                        y2={nodeHeight}
                        className="stroke-slate-300 dark:stroke-slate-600"
                        strokeWidth={1}
                      />
                      <text
                        x={nodeWidth * 0.325}
                        y={nodeHeight / 2 + 5}
                        textAnchor="middle"
                        className="fill-current font-mono text-sm font-semibold"
                      >
                        {node.value}
                      </text>
                      <circle
                        cx={nodeWidth * 0.825}
                        cy={nodeHeight / 2}
                        r={4}
                        className="fill-slate-400"
                      />
                    </>
                  )}
                </motion.g>

                {/* Forward next edge to immediate neighbor */}
                {nextIdx !== undefined && nextIdx === idx + 1 && (
                  <motion.line
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    x1={x + nodeWidth}
                    y1={y + nextLaneY}
                    x2={x + nodeWidth + gap - 4}
                    y2={y + nextLaneY}
                    className="stroke-slate-400"
                    strokeWidth={2}
                    markerEnd={`url(#arrow-${model.id})`}
                  />
                )}

                {/* Backward prev edge to immediate predecessor (Doubly Linked List) */}
                {isDoubly && prevIdx !== undefined && prevIdx === idx - 1 && (
                  <motion.line
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    x1={x}
                    y1={y + prevLaneY}
                    x2={x - gap + 4}
                    y2={y + prevLaneY}
                    className="stroke-violet-500"
                    strokeWidth={2}
                    markerEnd={`url(#prev-arrow-${model.id})`}
                  />
                )}

                {/* Non-adjacent prev arc (Doubly Linked List relinking / cycle) */}
                {isDoubly && prevIdx !== undefined && prevIdx !== idx - 1 && (() => {
                  const startX = x + nodeWidth * 0.12;
                  const targetX = padLeft + prevIdx * (nodeWidth + gap) + nodeWidth * 0.5;
                  const dropY = y + nodeHeight + Math.min(58, 26 + Math.abs(idx - prevIdx) * 10);
                  return (
                    <path
                      d={`M ${startX} ${y + nodeHeight} C ${startX} ${dropY}, ${targetX} ${dropY}, ${targetX} ${y + nodeHeight + 4}`}
                      fill="none"
                      className="stroke-violet-500"
                      strokeWidth={1.75}
                      strokeDasharray="4 3"
                      markerEnd={`url(#prev-arrow-${model.id})`}
                    />
                  );
                })()}

                {/* Forward skip / relink arc */}
                {nextIdx !== undefined && nextIdx > idx + 1 && (() => {
                  const targetX = padLeft + nextIdx * (nodeWidth + gap) + nodeWidth / 2;
                  const startX = x + nodeWidth * (isDoubly ? 0.88 : 0.82);
                  const dropY = y + nodeHeight + Math.min(54, 24 + (nextIdx - idx) * 10);
                  return (
                    <path
                      d={`M ${startX} ${y + nodeHeight} C ${startX} ${dropY}, ${targetX} ${dropY}, ${targetX} ${y + nodeHeight + 4}`}
                      fill="none"
                      className="stroke-indigo-500"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      markerEnd={`url(#arrow-${model.id})`}
                    />
                  );
                })()}

                {/* Back-edge / next-cycle arc (only shown once cycle is created or detected) */}
                {hasCycle && nextIdx !== undefined && nextIdx <= idx && (
                  <path
                    d={`M ${x + nodeWidth * (isDoubly ? 0.88 : 0.82)} ${y + nodeHeight} C ${
                      x + nodeWidth * (isDoubly ? 0.88 : 0.82)
                    } ${y + nodeHeight + 55}, ${padLeft + nextIdx * (nodeWidth + gap) + nodeWidth / 2} ${
                      y + nodeHeight + 55
                    }, ${padLeft + nextIdx * (nodeWidth + gap) + nodeWidth / 2} ${y + nodeHeight + 4}`}
                    fill="none"
                    className="stroke-rose-500"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    markerEnd={`url(#arrow-${model.id})`}
                  />
                )}

                {/* Trailing NULL terminator for next == null */}
                {node.nextId === null && (
                  <g>
                    <line
                      x1={x + nodeWidth}
                      y1={y + nextLaneY}
                      x2={x + nodeWidth + 24}
                      y2={y + nextLaneY}
                      className="stroke-slate-400"
                      strokeWidth={2}
                      markerEnd={`url(#arrow-${model.id})`}
                    />
                    <text
                      x={x + nodeWidth + 30}
                      y={y + nextLaneY + 4}
                      className="fill-slate-400 font-mono text-xs"
                    >
                      NULL
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </ZoomPanViewport>
    </section>
  );
}
