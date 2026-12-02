import { useMemo } from 'react';
import * as d3 from 'd3';
import { motion } from 'framer-motion';
import type { HeapModel, TreeNodeDatum } from '../../types/trace';

interface Props {
  model: HeapModel;
  speedMs?: number;
}

export function HeapVisualizer({ model, speedMs = 1200 }: Props) {
  const { name, typeName, items, root, activeIndices } = model;
  const activeSet = new Set(activeIndices);
  const animDuration = Math.min(0.4, Math.max(0.15, (speedMs / 1000) * 0.45));
  const nodeR = 20;

  const layout = useMemo(() => {
    if (!root) return null;
    const h = d3.hierarchy<TreeNodeDatum>(root, (d) => d.children);
    const treeLayout = d3.tree<TreeNodeDatum>().nodeSize([66, 60]);
    const laidOut = treeLayout(h);
    const descendants = laidOut.descendants();
    const minX = Math.min(...descendants.map((d) => d.x));
    const maxX = Math.max(...descendants.map((d) => d.x));
    const maxY = Math.max(...descendants.map((d) => d.y));
    const padX = 52;
    const padTop = 34;
    const padBottom = 32;
    const width = Math.max(320, maxX - minX + padX * 2);
    const height = Math.max(130, maxY + padTop + padBottom);
    const offsetX = padX - minX + Math.max(0, (width - (maxX - minX + padX * 2)) / 2);

    const nodes = descendants.map((d) => ({
      id: d.data.id,
      value: d.data.value,
      highlighted: d.data.highlighted,
      x: d.x + offsetX,
      y: d.y + padTop,
    }));

    const links = laidOut.links().map((l) => {
      const dx = l.target.x - l.source.x;
      const dy = l.target.y - l.source.y;
      const dist = Math.hypot(dx, dy) || 1;
      return {
        id: `${l.source.data.id}-${l.target.data.id}`,
        x1: l.source.x + offsetX + (dx / dist) * nodeR,
        y1: l.source.y + padTop + (dy / dist) * nodeR,
        x2: l.target.x + offsetX - (dx / dist) * nodeR,
        y2: l.target.y + padTop - (dy / dist) * nodeR,
      };
    });

    return { width, height, nodes, links };
  }, [root]);

  return (
    <section
      aria-label={`Heap ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            {typeName || 'Heap / Priority Queue'}
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          size {items.length}
        </span>
      </div>

      {items.length === 0 || !layout ? (
        <div
          className="rounded-lg border border-dashed px-3 py-4 text-center font-mono text-xs"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Empty heap
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto">
            <svg
              role="img"
              aria-label={`Binary heap tree for ${name}`}
              width={layout.width}
              height={layout.height}
              className="mx-auto block"
            >
              {layout.links.map((link) => (
                <motion.line
                  key={link.id}
                  initial={false}
                  animate={{ x1: link.x1, y1: link.y1, x2: link.x2, y2: link.y2 }}
                  transition={{ duration: animDuration }}
                  className="stroke-slate-300 dark:stroke-slate-600"
                  strokeWidth={2}
                />
              ))}
              {layout.nodes.map((node) => (
                <motion.g
                  key={node.id}
                  initial={false}
                  animate={{ x: node.x, y: node.y }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                >
                  <circle
                    r={nodeR}
                    className={
                      node.highlighted
                        ? 'fill-amber-500/20 stroke-amber-500'
                        : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600'
                    }
                    strokeWidth={2}
                  />
                  <text y={4} textAnchor="middle" className="fill-current font-mono text-xs font-bold">
                    {node.value.length > 5 ? `${node.value.slice(0, 4)}…` : node.value}
                  </text>
                </motion.g>
              ))}
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 border-t pt-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <span className="mr-1 font-mono text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Array:
            </span>
            {items.map((item, idx) => {
              const isAct = activeSet.has(idx);
              return (
                <div key={`${idx}-${String(item)}`} className="flex flex-col items-center">
                  <div
                    className={`flex h-8 min-w-[34px] items-center justify-center rounded-md border px-2 font-mono text-xs font-semibold ${
                      isAct ? 'border-amber-500 bg-amber-500/20' : ''
                    }`}
                    style={
                      !isAct
                        ? {
                            backgroundColor: 'var(--surface-muted)',
                            borderColor: 'var(--border-subtle)',
                          }
                        : undefined
                    }
                  >
                    {String(item)}
                  </div>
                  <span className="mt-0.5 font-mono text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                    [{idx}]
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

