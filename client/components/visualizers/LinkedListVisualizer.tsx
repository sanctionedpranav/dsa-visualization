import { motion } from 'framer-motion';
import type { LinkedListModel } from '../../types/trace';
import { ZoomPanControls, ZoomPanViewport, useZoomPan } from './ZoomPanControls';

interface Props {
  model: LinkedListModel;
}

export function LinkedListVisualizer({ model }: Props) {
  const { name, nodes, hasCycle } = model;
  const zoomPan = useZoomPan(true);
  const { fitToView, zoom } = zoomPan;
  const nodeWidth = 86;
  const nodeHeight = 46;
  const gap = 46;
  const padX = 24;
  const topPad = 42;
  const totalWidth = Math.max(360, padX * 2 + nodes.length * (nodeWidth + gap) + 56);

  const indexById = new Map<string, number>();
  nodes.forEach((n, idx) => indexById.set(n.id, idx));

  const hasForwardSkip = nodes.some((n, idx) => {
    const nextIdx = n.nextId ? indexById.get(n.nextId) : undefined;
    return nextIdx !== undefined && nextIdx > idx + 1;
  });
  const svgHeight = hasCycle || hasForwardSkip ? 176 : 132;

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
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
            Linked List
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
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
          aria-label={`Linked list ${name} with ${nodes.length} nodes`}
          viewBox={`0 0 ${totalWidth} ${svgHeight}`}
          preserveAspectRatio="xMinYMid meet"
          width={fitToView ? undefined : Math.round(totalWidth * zoom)}
          height={fitToView ? undefined : Math.round(svgHeight * zoom)}
          style={fitToView ? { width: '100%', height: 'auto', maxWidth: `${totalWidth}px`, maxHeight: '220px' } : undefined}
          className="block"
        >
          <title>{`Linked list ${name}`}</title>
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
          </defs>

          {nodes.map((node, idx) => {
            const x = padX + idx * (nodeWidth + gap);
            const y = topPad;
            const nextIdx = node.nextId ? indexById.get(node.nextId) : undefined;

            return (
              <g key={node.id}>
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
                </motion.g>

                {/* Edge to immediate next */}
                {nextIdx !== undefined && nextIdx === idx + 1 && (
                  <motion.line
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                    x1={x + nodeWidth}
                    y1={y + nodeHeight / 2}
                    x2={x + nodeWidth + gap - 4}
                    y2={y + nodeHeight / 2}
                    className="stroke-slate-400"
                    strokeWidth={2}
                    markerEnd={`url(#arrow-${model.id})`}
                  />
                )}

                {/* Forward skip / relink arc */}
                {nextIdx !== undefined && nextIdx > idx + 1 && (() => {
                  const targetX = padX + nextIdx * (nodeWidth + gap) + nodeWidth / 2;
                  const startX = x + nodeWidth * 0.82;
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

                {/* Back-edge / cycle arc */}
                {nextIdx !== undefined && nextIdx <= idx && (
                  <path
                    d={`M ${x + nodeWidth * 0.82} ${y + nodeHeight} C ${x + nodeWidth * 0.82} ${
                      y + nodeHeight + 55
                    }, ${padX + nextIdx * (nodeWidth + gap) + nodeWidth / 2} ${
                      y + nodeHeight + 55
                    }, ${padX + nextIdx * (nodeWidth + gap) + nodeWidth / 2} ${y + nodeHeight + 4}`}
                    fill="none"
                    className="stroke-rose-500"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    markerEnd={`url(#arrow-${model.id})`}
                  />
                )}

                {/* NULL terminator */}
                {node.nextId === null && (
                  <g>
                    <line
                      x1={x + nodeWidth}
                      y1={y + nodeHeight / 2}
                      x2={x + nodeWidth + 24}
                      y2={y + nodeHeight / 2}
                      className="stroke-slate-400"
                      strokeWidth={2}
                      markerEnd={`url(#arrow-${model.id})`}
                    />
                    <text
                      x={x + nodeWidth + 32}
                      y={y + nodeHeight / 2 + 4}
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

