import { isTraceRef, type HeapEntry, type TraceFrame, type TraceValue } from '../types/trace';

interface Props {
  frame: TraceFrame | undefined;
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

export function InspectorPane({ frame }: Props) {
  const stack = frame?.stack ?? [];
  const heap = frame?.heap ?? {};
  const topLocals = stack.length > 0 ? stack[stack.length - 1].locals : {};
  const stdout = frame?.stdout ?? '';

  return (
    <aside
      aria-label="Execution inspector"
      className="grid h-full min-h-0 grid-cols-1 gap-3 p-3 md:grid-cols-3"
      style={{
        backgroundColor: 'var(--surface-panel)',
      }}
    >
      {/* Variables Table */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
        <h3
          className="shrink-0 border-b px-2.5 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          Local Variables
        </h3>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {Object.keys(topLocals).length === 0 ? (
            <p className="p-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              No active locals
            </p>
          ) : (
            <table className="w-full border-collapse text-left font-mono text-xs">
              <caption className="sr-only">Current stack frame variables</caption>
              <thead>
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
                {Object.entries(topLocals).map(([name, val]) => (
                  <tr key={name} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="px-2.5 py-1 font-semibold text-indigo-600 dark:text-indigo-300">{name}</td>
                    <td className="px-2.5 py-1 break-all">{formatTraceValue(val, heap)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Call Stack */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
        <h3
          className="shrink-0 border-b px-2.5 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          Call Stack ({stack.length})
        </h3>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {stack.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Empty stack
            </p>
          ) : (
            <ol className="flex flex-col-reverse gap-1">
              {stack.map((sf, idx) => (
                <li
                  key={`${sf.fn}-${idx}`}
                  className={`rounded px-2 py-1 font-mono text-xs ${
                    idx === stack.length - 1
                      ? 'bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300'
                      : ''
                  }`}
                >
                  {sf.fn}()
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* Console Output */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
        <h3
          className="shrink-0 border-b px-2.5 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          Console Output
        </h3>
        <pre
          className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-2 font-mono text-xs"
          style={{ color: stdout ? 'var(--text-primary)' : 'var(--text-secondary)' }}
        >
          {stdout || '(no output yet)'}
        </pre>
      </div>
    </aside>
  );
}
