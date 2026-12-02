import { useMemo } from 'react';
import * as d3 from 'd3';
import { motion } from 'framer-motion';
import type { GraphModel } from '../../types/trace';

interface Props {
  model: GraphModel;
  speedMs?: number;
}

interface SimNode extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  highlighted?: boolean;
  visited?: boolean;
}

export function GraphVisualizer({ model }: Props) {
  const { name, directed, weighted, nodes, edges } = model;
  const nodeR = 21;

  const layout = useMemo(() => {
    const width = 480;
    const height = Math.max(240, Math.min(360, 180 + nodes.length * 14));
    const pad = 42;
    if (nodes.length === 0) return { width, height, positioned: [], links: [] };

    const count = nodes.length;
    const radius = Math.min(width, height) * 0.32;
    const simNodes: SimNode[] = nodes.map((n, i) => {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2;
      return {
        ...n,
        x: width / 2 + radius * Math.cos(angle),
        y: height / 2 + radius * Math.sin(angle),
      };
    });

    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks = edges
      .filter((e) => nodeById.has(e.from) && nodeById.has(e.to))
      .map((e) => ({ source: e.from, target: e.to, weight: e.weight }));

    const sim = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, { source: string; target: string }>(simLinks)
          .id((d) => d.id)
          .distance(96)
      )
      .force('charge', d3.forceManyBody().strength(-240))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collide', d3.forceCollide(nodeR + 18))
      .stop();

    for (let t = 0; t < 120; t++) {
      sim.tick();
      for (const n of simNodes) {
        n.x = Math.max(pad, Math.min(width - pad, n.x ?? width / 2));
        n.y = Math.max(pad, Math.min(height - pad, n.y ?? height / 2));
      }
    }

    const posMap = new Map(simNodes.map((n) => [n.id, { x: n.x ?? width / 2, y: n.y ?? height / 2 }]));
    const edgeSet = new Set(edges.map((e) => `${e.from}->${e.to}`));
    const renderedPairs = new Set<string>();

    const links = edges
      .map((e, idx) => {
        if (!directed) {
          const canon = e.from < e.to ? `${e.from}--${e.to}` : `${e.to}--${e.from}`;
          if (renderedPairs.has(canon)) return null;
          renderedPairs.add(canon);
        }
        const a = posMap.get(e.from);
        const b = posMap.get(e.to);
        if (!a || !b) return null;
        const hasReverse = directed && e.from !== e.to && edgeSet.has(`${e.to}->${e.from}`);
        return { id: `${e.from}-${e.to}-${idx}`, a, b, weight: e.weight, hasReverse, self: e.from === e.to };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return { width, height, positioned: simNodes, links };
  }, [nodes, edges, directed]);

  return (
    <section
      aria-label={`Graph ${name}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-purple-500/15 px-2 py-0.5 text-xs font-semibold text-purple-700 dark:text-purple-300">
            Graph ({directed ? 'Directed' : 'Undirected'}{weighted ? ', Weighted' : ''})
          </span>
          <h3 className="font-mono text-sm font-semibold">{name}</h3>
        </div>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          {nodes.length} nodes · {layout.links.length} edges
        </span>
      </div>

      {nodes.length === 0 ? (
        <div
          className="rounded-lg border border-dashed px-3 py-4 text-center font-mono text-xs"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Empty graph
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            role="img"
            aria-label={`Graph diagram ${name}`}
            width={layout.width}
            height={layout.height}
            className="mx-auto block"
          >
            <defs>
              <marker
                id={`graph-arrow-${model.id}`}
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

            {layout.links.map((link) => {
              if (link.self) {
                return (
                  <path
                    key={link.id}
                    d={`M ${link.a.x} ${link.a.y - nodeR} C ${link.a.x - 24} ${link.a.y - nodeR - 32}, ${link.a.x + 24} ${link.a.y - nodeR - 32}, ${link.a.x + 4} ${link.a.y - nodeR}`}
                    fill="none"
                    className="stroke-slate-400"
                    strokeWidth={2}
                    markerEnd={directed ? `url(#graph-arrow-${model.id})` : undefined}
                  />
                );
              }
              const dx = link.b.x - link.a.x;
              const dy = link.b.y - link.a.y;
              const dist = Math.hypot(dx, dy) || 1;
              const sx = link.a.x + (dx / dist) * nodeR;
              const sy = link.a.y + (dy / dist) * nodeR;
              const ex = link.b.x - (dx / dist) * (nodeR + (directed ? 4 : 0));
              const ey = link.b.y - (dy / dist) * (nodeR + (directed ? 4 : 0));

              const midX = (sx + ex) / 2;
              const midY = (sy + ey) / 2;
              const nx = -dy / dist;
              const ny = dx / dist;
              const curveOffset = link.hasReverse ? 18 : 0;
              const cx = midX + nx * curveOffset;
              const cy = midY + ny * curveOffset;

              return (
                <g key={link.id}>
                  <path
                    d={link.hasReverse ? `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}` : `M ${sx} ${sy} L ${ex} ${ey}`}
                    fill="none"
                    className="stroke-slate-400 dark:stroke-slate-500"
                    strokeWidth={2}
                    markerEnd={directed ? `url(#graph-arrow-${model.id})` : undefined}
                  />
                  {link.weight !== undefined && (
                    <g transform={`translate(${cx}, ${cy})`}>
                      <rect x={-11} y={-9} width={22} height={16} rx={4} className="fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600" strokeWidth={1} />
                      <text y={2.5} textAnchor="middle" className="fill-current font-mono text-[10px] font-semibold">
                        {link.weight}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {layout.positioned.map((node) => (
              <motion.g
                key={node.id}
                initial={false}
                animate={{ x: node.x ?? 0, y: node.y ?? 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              >
                <circle
                  r={nodeR}
                  className={
                    node.highlighted
                      ? 'fill-amber-500/25 stroke-amber-500'
                      : node.visited
                        ? 'fill-emerald-500/15 stroke-emerald-500'
                        : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-600'
                  }
                  strokeWidth={2.25}
                />
                <text y={4} textAnchor="middle" className="fill-current font-mono text-xs font-bold">
                  {node.label.length > 5 ? `${node.label.slice(0, 4)}…` : node.label}
                </text>
              </motion.g>
            ))}
          </svg>
        </div>
      )}
    </section>
  );
}
