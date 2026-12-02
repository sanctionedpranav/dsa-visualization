import { useMemo } from 'react';
import * as d3 from 'd3';
import { motion } from 'framer-motion';
import type { TreeModel, TreeNodeDatum } from '../../types/trace';
import { ZoomPanControls, ZoomPanViewport, useZoomPan } from './ZoomPanControls';

interface Props {
  model: TreeModel;
  speedMs?: number;
}

export function TreeVisualizer({ model, speedMs = 1200 }: Props) {
  const { name, root, kind = 'data', returningEdge } = model;
  const isRecursionTree = kind === 'recursion';
  const animDuration = Math.min(0.4, Math.max(0.16, (speedMs / 1000) * 0.5));
  const zoomPan = useZoomPan(true);
  const { fitToView, zoom } = zoomPan;

  const nodeR = isRecursionTree ? 25 : 22;

  const layout = useMemo(() => {
    if (!root) return null;
    const h = d3.hierarchy<TreeNodeDatum>(root, (d) => d.children);
    const nodeSpacingX = isRecursionTree ? 124 : 84;
    const levelSpacingY = isRecursionTree ? 104 : 82;

    // nodeSize guarantees sibling and cousin subtrees never overlap
    const treeLayout = d3.tree<TreeNodeDatum>().nodeSize([nodeSpacingX, levelSpacingY]);
    const laidOut = treeLayout(h);

    const descendants = laidOut.descendants();
    const minX = Math.min(...descendants.map((d) => d.x));
    const maxX = Math.max(...descendants.map((d) => d.x));
    const maxY = Math.max(...descendants.map((d) => d.y));

    const padX = isRecursionTree ? 92 : 76;
    const padTop = isRecursionTree ? 54 : 48;
    const padBottom = isRecursionTree ? 56 : 46;
    const width = Math.max(460, maxX - minX + padX * 2);
    const height = Math.max(220, maxY + padTop + padBottom);
    const offsetX = padX - minX + Math.max(0, (width - (maxX - minX + padX * 2)) / 2);

    const posById = new Map<string, { x: number; y: number }>();
    const nodes = descendants.map((n) => {
      const x = n.x + offsetX;
      const y = n.y + padTop;
      posById.set(n.data.id, { x, y });
      return {
        id: n.data.id,
        value: n.data.value,
        pointers: n.data.pointers,
        highlighted: n.data.highlighted,
        visitState: n.data.visitState,
        status: n.data.status ?? 'default',
        returnLabel: n.data.returnLabel,
        hasChildren: (n.children?.length ?? 0) > 0,
        x,
        y,
      };
    });

    const links = laidOut.links().map((l) => ({
      id: `${l.source.data.id}-${l.target.data.id}`,
      sourceId: l.source.data.id,
      targetId: l.target.data.id,
      x1: l.source.x + offsetX,
      y1: l.source.y + padTop,
      x2: l.target.x + offsetX,
      y2: l.target.y + padTop,
      active: l.target.data.highlighted || l.target.data.status === 'active' || l.target.data.visitState === 'visiting',
    }));

    return { width, height, nodes, links, posById };
  }, [root, isRecursionTree]);

  const retFrom = returningEdge && layout ? layout.posById.get(returningEdge.fromId) : undefined;
  const retTo = returningEdge && layout ? layout.posById.get(returningEdge.toId) : undefined;
  const hasVisitStates =
    !isRecursionTree && Boolean(layout?.nodes.some((n) => n.visitState !== undefined));

  return (
    <section
      aria-label={`${isRecursionTree ? 'Recursion Tree' : 'Tree'} ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
              isRecursionTree
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {isRecursionTree ? 'Recursion Tree (Multi-Branch)' : 'Binary / N-ary Tree'}
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRecursionTree && (
            <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Active Call
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Returning ↑
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Returned
              </span>
            </div>
          )}

          {hasVisitStates && (
            <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Visiting
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-teal-500" /> Queued
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Visited
              </span>
            </div>
          )}

          <ZoomPanControls state={zoomPan} />
        </div>
      </div>

      {!layout ? (
        <div className="py-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Empty tree (null)
        </div>
      ) : (
        <ZoomPanViewport state={zoomPan}>
          <svg
            role="img"
            aria-label={`${isRecursionTree ? 'Recursion tree' : 'Tree'} ${name}`}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="xMidYMid meet"
            width={fitToView ? undefined : Math.round(layout.width * zoom)}
            height={fitToView ? undefined : Math.round(layout.height * zoom)}
            style={fitToView ? { width: '100%', height: 'auto', maxHeight: '460px' } : undefined}
            className="mx-auto block"
          >
            <title>{`${isRecursionTree ? 'Recursion tree' : 'Tree'} ${name}`}</title>
            <defs>
              <marker
                id={`tree-call-arrow-${model.id}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
              </marker>
              <marker
                id={`tree-active-arrow-${model.id}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#6366f1" />
              </marker>
              <marker
                id={`tree-return-arrow-${model.id}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
              </marker>
            </defs>

            {/* Downward call edges */}
            {layout.links.map((link) => {
              const r = nodeR;
              const dx = link.x2 - link.x1;
              const dy = link.y2 - link.y1;
              const dist = Math.hypot(dx, dy) || 1;
              const sx = link.x1 + (dx / dist) * r;
              const sy = link.y1 + (dy / dist) * r;
              const ex = link.x2 - (dx / dist) * (r + 3);
              const ey = link.y2 - (dy / dist) * (r + 3);

              return (
                <motion.line
                  key={link.id}
                  initial={false}
                  animate={{ x1: sx, y1: sy, x2: ex, y2: ey }}
                  transition={{ duration: animDuration }}
                  className={
                    link.active
                      ? 'stroke-indigo-500'
                      : 'stroke-slate-300 dark:stroke-slate-600'
                  }
                  strokeWidth={link.active ? 2.5 : 2}
                  markerEnd={
                    isRecursionTree
                      ? link.active
                        ? `url(#tree-active-arrow-${model.id})`
                        : `url(#tree-call-arrow-${model.id})`
                      : undefined
                  }
                />
              );
            })}

            {/* Animated upward return arrow (going back from child / null to parent) */}
            {retFrom && retTo && returningEdge && (
              <g>
                {(() => {
                  const dx = retTo.x - retFrom.x;
                  const dy = retTo.y - retFrom.y;
                  const midX = (retFrom.x + retTo.x) / 2;
                  const midY = (retFrom.y + retTo.y) / 2;
                  // Curve slightly outward so it does not overlap the downward line
                  const sideOffset = dx >= 0 ? -34 : 34;
                  const ctrlX = midX + sideOffset;
                  const ctrlY = midY;
                  const startX = retFrom.x + (dx >= 0 ? -12 : 12);
                  const startY = retFrom.y - 18;
                  const endX = retTo.x + (dx >= 0 ? -16 : 16);
                  const endY = retTo.y + 20;
                  const labelX = ctrlX + (dx >= 0 ? -4 : 4);
                  const labelY = midY;
                  const pillW = Math.max(58, returningEdge.label.length * 6.5 + 14);
                  void dy;

                  return (
                    <>
                      <motion.path
                        initial={{ pathLength: 0.1, opacity: 0.4 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: animDuration, ease: 'easeOut' }}
                        d={`M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth={2.75}
                        strokeDasharray="5 3"
                        markerEnd={`url(#tree-return-arrow-${model.id})`}
                      />
                      <rect
                        x={labelX - pillW / 2}
                        y={labelY - 10}
                        width={pillW}
                        height={18}
                        rx={9}
                        fill="#f59e0b"
                      />
                      <text
                        x={labelX}
                        y={labelY + 3}
                        textAnchor="middle"
                        className="fill-white font-mono text-[10px] font-bold"
                      >
                        ↩ {returningEdge.label}
                      </text>
                    </>
                  );
                })()}
              </g>
            )}

            {/* Circular tree nodes */}
            {layout.nodes.map((node) => {
              const isNullNode = node.value === 'null';
              let circleClass =
                'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600';
              if (node.status === 'returning') {
                circleClass = 'fill-amber-500/25 stroke-amber-500';
              } else if (node.visitState === 'visiting') {
                circleClass = 'fill-amber-500/25 stroke-amber-500';
              } else if (node.visitState === 'queued') {
                circleClass = 'fill-teal-500/20 stroke-teal-500';
              } else if (node.visitState === 'visited') {
                circleClass = 'fill-emerald-500/15 stroke-emerald-500';
              } else if (node.highlighted || node.status === 'active') {
                circleClass = 'fill-indigo-500/20 stroke-indigo-500';
              } else if (node.status === 'returned') {
                circleClass = isNullNode
                  ? 'fill-slate-200/80 stroke-slate-400 dark:fill-slate-800/70 dark:stroke-slate-500'
                  : 'fill-emerald-500/15 stroke-emerald-500';
              }

              return (
                <motion.g
                  key={node.id}
                  initial={false}
                  animate={{ x: node.x, y: node.y }}
                  transition={{ type: 'spring', stiffness: 240, damping: 24 }}
                >
                  {node.pointers.length > 0 && (
                    <text
                      y={-28}
                      textAnchor="middle"
                      className="fill-indigo-500 dark:fill-indigo-300 font-mono text-[11px] font-semibold"
                    >
                      {node.pointers.join(', ')} ↓
                    </text>
                  )}

                  <circle
                    r={nodeR}
                    className={circleClass}
                    strokeWidth={2.25}
                    strokeDasharray={isNullNode ? '4 3' : undefined}
                  />
                  {(() => {
                    const maxChars = isRecursionTree ? 5 : 4;
                    const isTruncated = node.value.length > maxChars;
                    const displayVal = isTruncated
                      ? `${node.value.slice(0, maxChars - 1)}…`
                      : node.value;
                    const fontSizeClass = isNullNode
                      ? 'text-[10.5px] opacity-75'
                      : displayVal.length >= 5
                        ? 'text-[10px]'
                        : displayVal.length === 4
                          ? 'text-[11px]'
                          : 'text-xs';
                    return (
                      <text y={4} textAnchor="middle" className={`fill-current font-mono font-bold ${fontSizeClass}`}>
                        {isTruncated && <title>{node.value}</title>}
                        {displayVal}
                      </text>
                    );
                  })()}

                  {isRecursionTree && node.status === 'returned' && node.returnLabel && (() => {
                    const rawRet = node.returnLabel.replace(/^return\s+/, '');
                    const shortRet = rawRet.length > 9 ? `${rawRet.slice(0, 8)}…` : rawRet;
                    // Place return badge beside non-leaf nodes so it never collides with child edges,
                    // and centered below leaf nodes where there is generous vertical whitespace.
                    if (node.hasChildren) {
                      return (
                        <g transform={`translate(${nodeR + 6}, -12)`}>
                          <rect
                            width={Math.max(30, shortRet.length * 6.2 + 16)}
                            height={16}
                            rx={8}
                            className="fill-emerald-500/15 stroke-emerald-500/60"
                            strokeWidth={1}
                          />
                          <text
                            x={Math.max(30, shortRet.length * 6.2 + 16) / 2}
                            y={11}
                            textAnchor="middle"
                            className="fill-emerald-700 dark:fill-emerald-300 font-mono text-[9.5px] font-semibold"
                          >
                            {rawRet.length > 9 && <title>{node.returnLabel}</title>}
                            ↩ {shortRet}
                          </text>
                        </g>
                      );
                    }
                    return (
                      <text
                        y={nodeR + 15}
                        textAnchor="middle"
                        className="fill-emerald-600 dark:fill-emerald-400 font-mono text-[10px] font-semibold"
                      >
                        {rawRet.length > 9 && <title>{node.returnLabel}</title>}
                        ↩ {shortRet}
                      </text>
                    );
                  })()}
                </motion.g>
              );
            })}
          </svg>
        </ZoomPanViewport>
      )}
    </section>
  );
}
