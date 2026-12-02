import { CheckCircle2 } from 'lucide-react';
import type { DetectedScene, TraceFrame } from '../../types/trace';
import { ArrayVisualizer } from './ArrayVisualizer';
import { GraphVisualizer } from './GraphVisualizer';
import { GridVisualizer } from './GridVisualizer';
import { HeapVisualizer } from './HeapVisualizer';
import { LinkedListVisualizer } from './LinkedListVisualizer';
import { HashMapVisualizer, HashSetVisualizer } from './MapSetVisualizer';
import { MathVisualizer } from './MathVisualizer';
import { QueueVisualizer } from './QueueVisualizer';
import { RecursionVisualizer } from './RecursionVisualizer';
import { StackVisualizer } from './StackVisualizer';
import { StringVisualizer } from './StringVisualizer';
import { TreeVisualizer } from './TreeVisualizer';

interface Props {
  scene: DetectedScene;
  frame: TraceFrame | undefined;
  speedMs: number;
  error?: string;
  truncatedReason?: 'MAX_STEPS' | 'TIMEOUT' | null;
  isRunning: boolean;
  isFinalStep?: boolean;
}

export function VisualizerCanvas({
  scene,
  frame,
  speedMs,
  error,
  truncatedReason,
  isRunning,
  isFinalStep = false,
}: Props) {
  const rawStdout = frame?.stdout ?? '';
  const outputMatch = rawStdout.match(/^Output:\s*(.+)$/m);
  const finalOutputText = outputMatch
    ? outputMatch[1].trim()
    : isFinalStep && rawStdout.trim()
      ? rawStdout.trim()
      : null;
  const hasOtherVisualsBesideRecursion =
    scene.recursion !== null &&
    (scene.recursion.callTree !== null ||
      scene.trees.length > 0 ||
      (scene.graphs?.length ?? 0) > 0 ||
      (scene.heaps?.length ?? 0) > 0 ||
      (scene.grids?.length ?? 0) > 0 ||
      scene.arrays.length > 0 ||
      scene.strings.length > 0 ||
      (scene.maps?.length ?? 0) > 0 ||
      (scene.sets?.length ?? 0) > 0 ||
      scene.stacks.length > 0 ||
      scene.queues.length > 0 ||
      scene.linkedLists.length > 0);

  const hasVisuals =
    scene.arrays.length > 0 ||
    scene.strings.length > 0 ||
    scene.stacks.length > 0 ||
    scene.queues.length > 0 ||
    scene.linkedLists.length > 0 ||
    scene.trees.length > 0 ||
    (scene.maps?.length ?? 0) > 0 ||
    (scene.sets?.length ?? 0) > 0 ||
    (scene.grids?.length ?? 0) > 0 ||
    (scene.heaps?.length ?? 0) > 0 ||
    (scene.graphs?.length ?? 0) > 0 ||
    scene.recursion !== null ||
    scene.math !== null;

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-700 dark:text-rose-300 whitespace-pre-wrap"
        >
          {error}
        </div>
      )}

      {truncatedReason && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          Trace stopped early ({truncatedReason === 'MAX_STEPS' ? 'step limit reached' : 'execution timeout'}).
        </div>
      )}

      {frame && (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 shadow-xs"
          style={{
            backgroundColor: 'var(--surface-panel)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="shrink-0 rounded-md bg-indigo-600 px-2 py-0.5 font-mono text-xs font-semibold text-white">
              ▶ Line {frame.line}
            </span>
            <span className="truncate font-mono text-xs font-medium">
              {scene.stepDescription || `Line ${frame.line}`}
            </span>
            {scene.conditionCallout && (
              <span
                className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  scene.conditionCallout.result
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                }`}
                title={scene.conditionCallout.expression}
              >
                {scene.conditionCallout.result ? '✓' : '✕'} {scene.conditionCallout.evaluated} →{' '}
                {String(scene.conditionCallout.result)}
              </span>
            )}
          </div>
          {scene.actionSummary.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {scene.actionSummary.slice(1).map((item, i) => (
                <span
                  key={`${item}-${i}`}
                  className="rounded-md border px-2 py-0.5 font-mono text-[11px]"
                  style={{
                    backgroundColor: 'var(--surface-muted)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {isFinalStep && finalOutputText && (
        <div
          role="status"
          aria-label="Final result"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              {outputMatch ? 'Final Output' : 'Console Result'}
            </span>
          </div>
          <code className="font-mono text-sm font-bold text-emerald-900 dark:text-emerald-100 break-all">
            {finalOutputText}
          </code>
        </div>
      )}

      {isRunning ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Capturing execution trace…
          </p>
        </div>
      ) : !frame ? (
        <div
          className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="mb-1 text-base font-semibold">Ready to Visualize</h3>
          <p className="max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
            Write or paste a DSA algorithm in JavaScript, Python, C, C++, or Java and click{' '}
            <strong>Run &amp; Animate</strong>. Arrays, linked lists, stacks, queues, trees,
            recursion, and math are detected automatically.
          </p>
        </div>
      ) : !hasVisuals ? (
        <div
          className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-sm font-medium">
            No visual structure in scope on line {frame.line}.
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Step forward to see structures appear as they are allocated, or change the{' '}
            <strong>Question Type</strong> selector above the editor.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {scene.math && <MathVisualizer model={scene.math} speedMs={speedMs} />}

          {/* Side-by-side Call Stack + other visualizers (never overlaps) */}
          {scene.recursion && hasOtherVisualsBesideRecursion ? (
            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[290px_1fr]">
              <div className="xl:sticky xl:top-0">
                <RecursionVisualizer model={scene.recursion} speedMs={speedMs} />
              </div>
              <div className="flex flex-col gap-4 min-w-0">
                {scene.recursion.callTree && (
                  <TreeVisualizer model={scene.recursion.callTree} speedMs={speedMs} />
                )}
                {scene.trees.map((tree) => (
                  <TreeVisualizer key={tree.id} model={tree} speedMs={speedMs} />
                ))}
                {scene.graphs?.map((g) => (
                  <GraphVisualizer key={g.id + g.name} model={g} speedMs={speedMs} />
                ))}
                {scene.heaps?.map((h) => (
                  <HeapVisualizer key={h.id + h.name} model={h} speedMs={speedMs} />
                ))}
                {scene.grids?.map((gr) => (
                  <GridVisualizer key={gr.id + gr.name} model={gr} speedMs={speedMs} />
                ))}
                {scene.arrays.map((arr) => (
                  <ArrayVisualizer key={arr.id + arr.name} model={arr} speedMs={speedMs} />
                ))}
                {scene.strings.map((strModel) => (
                  <StringVisualizer key={strModel.id + strModel.name} model={strModel} speedMs={speedMs} />
                ))}
                {scene.maps?.map((mp) => (
                  <HashMapVisualizer key={mp.id + mp.name} model={mp} speedMs={speedMs} />
                ))}
                {scene.sets?.map((st) => (
                  <HashSetVisualizer key={st.id + st.name} model={st} speedMs={speedMs} />
                ))}
                {scene.stacks.map((st) => (
                  <StackVisualizer key={st.id + st.name} model={st} speedMs={speedMs} />
                ))}
                {scene.queues.map((q) => (
                  <QueueVisualizer key={q.id + q.name} model={q} speedMs={speedMs} />
                ))}
                {scene.linkedLists.map((ll) => (
                  <LinkedListVisualizer key={ll.id} model={ll} />
                ))}
              </div>
            </div>
          ) : (
            <>
              {scene.recursion && (
                <RecursionVisualizer model={scene.recursion} speedMs={speedMs} />
              )}
              {scene.trees.map((tree) => (
                <TreeVisualizer key={tree.id} model={tree} speedMs={speedMs} />
              ))}
              {scene.graphs?.map((g) => (
                <GraphVisualizer key={g.id + g.name} model={g} speedMs={speedMs} />
              ))}
              {scene.heaps?.map((h) => (
                <HeapVisualizer key={h.id + h.name} model={h} speedMs={speedMs} />
              ))}
              {scene.grids?.map((gr) => (
                <GridVisualizer key={gr.id + gr.name} model={gr} speedMs={speedMs} />
              ))}
              {scene.arrays.map((arr) => (
                <ArrayVisualizer key={arr.id + arr.name} model={arr} speedMs={speedMs} />
              ))}
              {scene.strings.map((strModel) => (
                <StringVisualizer key={strModel.id + strModel.name} model={strModel} speedMs={speedMs} />
              ))}
              {scene.maps?.map((mp) => (
                <HashMapVisualizer key={mp.id + mp.name} model={mp} speedMs={speedMs} />
              ))}
              {scene.sets?.map((st) => (
                <HashSetVisualizer key={st.id + st.name} model={st} speedMs={speedMs} />
              ))}
              {scene.stacks.map((st) => (
                <StackVisualizer key={st.id + st.name} model={st} speedMs={speedMs} />
              ))}
              {scene.queues.map((q) => (
                <QueueVisualizer key={q.id + q.name} model={q} speedMs={speedMs} />
              ))}
              {scene.linkedLists.map((ll) => (
                <LinkedListVisualizer key={ll.id} model={ll} />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
