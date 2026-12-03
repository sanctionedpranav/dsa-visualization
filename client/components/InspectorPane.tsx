import { useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2 } from 'lucide-react';
import { isTraceRef, type HeapEntry, type TraceFrame, type TraceValue } from '../types/trace';

export type InspectorSizeMode = 'normal' | 'tall' | 'collapsed';
type InspectorTab = 'all' | 'vars' | 'stack' | 'console';

interface Props {
  frame: TraceFrame | undefined;
  prevFrame?: TraceFrame;
  sizeMode?: InspectorSizeMode;
  onSizeModeChange?: (mode: InspectorSizeMode) => void;
}

function formatTraceValue(val: TraceValue, heap: Record<string, HeapEntry>, depth = 0): string {
  if (val === null) return 'null';
  if (typeof val === 'object') {
    if ('kind' in val && val.kind === 'undefined') return 'undefined';
    if (isTraceRef(val)) {
      const entry = heap[val.ref];
      if (!entry) return val.ref;
      if (depth > 1) return `[${entry.typeName || entry.kind}]`;
      if (entry.kind === 'array') {
        const preview = entry.items.slice(0, 8).map((x) => formatTraceValue(x, heap, depth + 1));
        const suffix = entry.items.length > 8 ? ', …' : '';
        return `[${preview.join(', ')}${suffix}]`;
      }
      if (entry.kind === 'set') {
        const preview = entry.items.slice(0, 6).map((x) => formatTraceValue(x, heap, depth + 1));
        return `Set(${preview.join(', ')})`;
      }
      if (entry.kind === 'map') {
        const preview = entry.entries
          .slice(0, 4)
          .map(([k, v]) => `${k}: ${formatTraceValue(v, heap, depth + 1)}`);
        return `{${preview.join(', ')}}`;
      }
      if (entry.kind === 'object') {
        const preview = Object.entries(entry.fields)
          .slice(0, 4)
          .map(([k, v]) => `${k}: ${formatTraceValue(v, heap, depth + 1)}`);
        return `${entry.typeName}(${preview.join(', ')})`;
      }
    }
  }
  return String(val);
}

export function InspectorPane({
  frame,
  prevFrame,
  sizeMode = 'normal',
  onSizeModeChange,
}: Props) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('all');

  const stack = frame?.stack ?? [];
  const heap = frame?.heap ?? {};
  const topLocals = stack.length > 0 ? stack[stack.length - 1].locals : {};
  const prevStack = prevFrame?.stack ?? [];
  const prevHeap = prevFrame?.heap ?? {};
  const sameTopFrame =
    prevFrame !== undefined &&
    prevStack.length === stack.length &&
    stack.length > 0 &&
    prevStack[prevStack.length - 1].fn === stack[stack.length - 1].fn;
  const prevTopLocals = sameTopFrame ? prevStack[prevStack.length - 1].locals : undefined;
  const stdout = frame?.stdout ?? '';

  const localEntries = Object.entries(topLocals).map(([name, val]) => {
    const curText = formatTraceValue(val, heap);
    const hadPrev = prevTopLocals !== undefined && name in prevTopLocals;
    const prevText = hadPrev ? formatTraceValue(prevTopLocals[name], prevHeap) : undefined;
    const isChanged = prevText !== undefined && prevText !== curText;
    const isNew = prevTopLocals !== undefined && !hadPrev;
    return { name, curText, prevText, isChanged, isNew };
  });

  const changedCount = localEntries.filter((e) => e.isChanged || e.isNew).length;
  const stdoutLines = stdout ? stdout.replace(/\n$/, '').split('\n').length : 0;

  const showVars = activeTab === 'all' || activeTab === 'vars';
  const showStack = activeTab === 'all' || activeTab === 'stack';
  const showConsole = activeTab === 'all' || activeTab === 'console';

  return (
    <aside
      aria-label="Execution inspector"
      className="flex h-full min-h-0 flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--surface-panel)',
      }}
    >
      {/* Compact Inspector Toolbar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1"
        style={{
          backgroundColor: 'var(--surface-muted)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div role="tablist" aria-label="Inspector view" className="inline-flex items-center gap-1">
          {(
            [
              { id: 'all', label: 'All 3 Panels' },
              { id: 'vars', label: `Variables (${localEntries.length})` },
              { id: 'stack', label: `Stack (${stack.length})` },
              { id: 'console', label: stdoutLines > 0 ? `Console (${stdoutLines})` : 'Console' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (sizeMode === 'collapsed' && onSizeModeChange) onSizeModeChange('normal');
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'hover:bg-indigo-500/10'
                }`}
                style={!active ? { color: 'var(--text-secondary)' } : undefined}
              >
                {tab.label}
              </button>
            );
          })}
          {changedCount > 0 && (
            <span className="ml-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              {changedCount} updated
            </span>
          )}
        </div>

        {onSizeModeChange && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSizeModeChange(sizeMode === 'tall' ? 'normal' : 'tall')}
              aria-pressed={sizeMode === 'tall'}
              title={sizeMode === 'tall' ? 'Restore normal inspector height' : 'Expand inspector height'}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium hover:bg-indigo-500/10 ${
                sizeMode === 'tall' ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' : ''
              }`}
              style={sizeMode !== 'tall' ? { borderColor: 'var(--border-subtle)' } : undefined}
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>{sizeMode === 'tall' ? 'Standard' : 'Tall'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSizeModeChange(sizeMode === 'collapsed' ? 'normal' : 'collapsed')}
              aria-expanded={sizeMode !== 'collapsed'}
              aria-label={sizeMode === 'collapsed' ? 'Expand inspector panel' : 'Collapse inspector panel'}
              className="inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium hover:bg-indigo-500/10"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {sizeMode === 'collapsed' ? (
                <>
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  <span>Show</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  <span>Hide</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {sizeMode !== 'collapsed' && (
        <div
          className={`grid min-h-0 flex-1 grid-cols-1 gap-2 p-2 ${
            activeTab === 'all'
              ? 'md:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)_minmax(0,1.15fr)]'
              : ''
          }`}
        >
          {/* Variables Table */}
          {showVars && (
            <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div
                className="flex shrink-0 items-center justify-between border-b px-2.5 py-1"
                style={{
                  backgroundColor: 'var(--surface-muted)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <h3 className="text-xs font-semibold">Local Variables</h3>
                <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {localEntries.length}
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {localEntries.length === 0 ? (
                  <p className="p-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    No active locals
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left font-mono text-xs">
                    <caption className="sr-only">Current stack frame variables</caption>
                    <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--surface-panel)' }}>
                      <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                        <th scope="col" className="px-2.5 py-1 font-medium">
                          Name
                        </th>
                        <th scope="col" className="px-2.5 py-1 font-medium">
                          Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {localEntries.map(({ name, curText, prevText, isChanged, isNew }) => (
                        <tr
                          key={name}
                          className={`border-b last:border-b-0 transition-colors ${
                            isChanged
                              ? 'bg-amber-500/10'
                              : isNew
                                ? 'bg-emerald-500/10'
                                : ''
                          }`}
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="px-2.5 py-1 font-semibold text-indigo-600 dark:text-indigo-300 whitespace-nowrap align-top">
                            {name}
                          </td>
                          <td className="px-2.5 py-1 break-all">
                            {isChanged ? (
                              <span className="inline-flex flex-wrap items-center gap-1">
                                <span className="line-through opacity-55">{prevText}</span>
                                <span aria-hidden="true" className="text-amber-600 dark:text-amber-400">
                                  →
                                </span>
                                <span className="font-semibold text-amber-700 dark:text-amber-300">
                                  {curText}
                                </span>
                              </span>
                            ) : isNew ? (
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-emerald-500/20 px-1 py-0.2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  new
                                </span>
                                <span>{curText}</span>
                              </span>
                            ) : (
                              curText
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* Call Stack */}
          {showStack && (
            <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3
                className="shrink-0 border-b px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--surface-muted)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                Call Stack ({stack.length})
              </h3>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {stack.length === 0 ? (
                  <p className="p-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Empty stack
                  </p>
                ) : (
                  <ol className="flex flex-col-reverse gap-1">
                    {stack.map((sf, idx) => {
                      const isTop = idx === stack.length - 1;
                      const argPreview = Object.entries(sf.locals)
                        .filter(([k]) => !/^__arg_\d+$/.test(k))
                        .slice(0, 3)
                        .map(([k, v]) => `${k}=${formatTraceValue(v, heap)}`)
                        .join(', ');
                      return (
                        <li
                          key={`${sf.fn}-${idx}`}
                          className={`flex items-center justify-between gap-2 rounded px-2 py-1 font-mono text-xs ${
                            isTop
                              ? 'bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300'
                              : ''
                          }`}
                        >
                          <span className="shrink-0">{sf.fn}()</span>
                          {argPreview && (
                            <span
                              className="truncate text-[10.5px] font-normal"
                              style={{ color: 'var(--text-secondary)' }}
                              title={argPreview}
                            >
                              {argPreview}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          )}

          {/* Console Output */}
          {showConsole && (
            <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
              <div
                className="flex shrink-0 items-center justify-between border-b px-2.5 py-1"
                style={{
                  backgroundColor: 'var(--surface-muted)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <h3 className="text-xs font-semibold">Console Output</h3>
                {stdoutLines > 0 && (
                  <span className="font-mono text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {stdoutLines} {stdoutLines === 1 ? 'line' : 'lines'}
                  </span>
                )}
              </div>
              <pre
                className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-2 font-mono text-xs"
                style={{ color: stdout ? 'var(--text-primary)' : 'var(--text-secondary)' }}
              >
                {stdout || '(no output yet)'}
              </pre>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
