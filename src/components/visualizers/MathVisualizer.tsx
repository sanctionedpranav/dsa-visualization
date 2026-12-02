import { motion } from 'framer-motion';
import type { MathModel } from '../../types/trace';

interface Props {
  model: MathModel;
  speedMs?: number;
}

export function MathVisualizer({ model, speedMs = 1200 }: Props) {
  const { title, variables, formula, modulo, digits, bits, sieve, history } = model;
  const animDuration = Math.min(0.4, Math.max(0.16, (speedMs / 1000) * 0.5));

  return (
    <section
      aria-label={`Math visualizer: ${title}`}
      className="rounded-xl border p-4 shadow-sm"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            Math
          </span>
          <h3 className="text-sm font-semibold">{title}</h3>
        </div>
      </div>

      {/* Live Substituted Formula */}
      {formula && (
        <motion.div
          key={formula}
          initial={{ opacity: 0.5, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: animDuration * 0.7 }}
          className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-mono text-sm font-semibold text-amber-900 dark:text-amber-200"
        >
          {formula}
        </motion.div>
      )}

      {/* Scalar Variable State Cards */}
      {variables.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2.5">
          {variables.map((v) => (
            <motion.div
              key={v.name}
              layout
              animate={{ scale: v.changed ? 1.05 : 1 }}
              transition={{ duration: animDuration * 0.6 }}
              className={`flex min-w-[84px] flex-col rounded-xl border-2 px-3 py-2 font-mono ${
                v.changed
                  ? 'border-indigo-500 bg-indigo-500/15'
                  : 'border-slate-300 bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/70'
              }`}
            >
              <span className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {v.name}
              </span>
              <span className="text-base font-bold">{String(v.value)}</span>
              {v.changed && v.prevValue !== undefined && (
                <span className="mt-0.5 text-[10px] text-indigo-600 dark:text-indigo-300">
                  {String(v.prevValue)} → {String(v.value)}
                </span>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {/* Visual Modulo / Division Bar */}
      {modulo && modulo.dividend > 0 && (
        <div
          className="mb-4 rounded-lg border p-3"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <span className="font-semibold">
              {modulo.dividend} = {modulo.quotient} × {modulo.divisor} + {modulo.remainder}
            </span>
            <span className="rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-200">
              Remainder: {modulo.remainder}
            </span>
          </div>
          <div className="flex h-7 w-full overflow-hidden rounded-md border" style={{ borderColor: 'var(--border-subtle)' }}>
            {Array.from({ length: Math.min(modulo.quotient, 12) }).map((_, i) => (
              <div
                key={i}
                style={{ width: `${(modulo.divisor / modulo.dividend) * 100}%` }}
                className="flex items-center justify-center border-r border-white/40 bg-indigo-500/75 font-mono text-[11px] font-bold text-white"
              >
                {modulo.divisor}
              </div>
            ))}
            {modulo.quotient > 12 && (
              <div className="flex flex-1 items-center justify-center bg-indigo-500/75 font-mono text-[11px] font-bold text-white">
                {modulo.quotient} × {modulo.divisor}
              </div>
            )}
            {modulo.remainder > 0 && (
              <div
                style={{ width: `${Math.max(8, (modulo.remainder / modulo.dividend) * 100)}%` }}
                className="flex items-center justify-center bg-amber-500 font-mono text-[11px] font-bold text-white"
              >
                {modulo.remainder}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Digit Breakdown Strip */}
      {digits && (
        <div
          className="mb-4 rounded-lg border p-3"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 font-mono text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Digits of {digits.name} ({digits.value})
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {digits.digits.map((d, idx) => {
              const isLast = idx === digits.digits.length - 1;
              return (
                <div
                  key={`${idx}-${d}`}
                  className={`flex h-10 w-10 flex-col items-center justify-center rounded-lg border-2 font-mono text-sm font-bold ${
                    digits.highlightLast && isLast
                      ? 'border-amber-500 bg-amber-500/20'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                  }`}
                >
                  <span>{d}</span>
                  {digits.highlightLast && isLast && (
                    <span className="text-[8px] font-semibold text-amber-700 dark:text-amber-300">%10</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Binary / Bitwise Strip */}
      {bits && (
        <div
          className="mb-4 rounded-lg border p-3"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 flex items-center justify-between font-mono text-xs">
            <span className="font-semibold">
              Binary of {bits.name} ({bits.value})
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>LSB (&amp; 1) = {bits.bits.slice(-1)}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {bits.bits.split('').map((b, idx) => {
              const isLsb = idx === bits.bits.length - 1;
              return (
                <div
                  key={idx}
                  className={`flex h-9 w-8 flex-col items-center justify-center rounded border-2 font-mono text-xs font-bold ${
                    isLsb
                      ? 'border-amber-500 bg-amber-500/20'
                      : b === '1'
                        ? 'border-indigo-500 bg-indigo-500/20'
                        : 'border-slate-300 bg-white/60 dark:border-slate-700 dark:bg-slate-800/60'
                  }`}
                >
                  <span>{b}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Prime Sieve Grid */}
      {sieve && (
        <div
          className="mb-4 rounded-lg border p-3"
          style={{
            backgroundColor: 'var(--surface-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold">{sieve.name} Sieve Grid</span>
            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Prime
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" /> Composite
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> Current
              </span>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10">
            {sieve.items.map((cell) => {
              const isActive = sieve.activeIndex === cell.index;
              return (
                <div
                  key={cell.index}
                  className={`flex h-9 items-center justify-center rounded-lg border-2 font-mono text-xs font-bold transition-colors ${
                    isActive
                      ? 'border-indigo-500 bg-indigo-500/25'
                      : cell.isPrime
                        ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                        : 'border-slate-300/70 bg-slate-200/60 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-800/50'
                  }`}
                >
                  {cell.index}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Step Calculation History */}
      {history.length > 0 && (
        <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="mb-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Calculation Trail
          </div>
          <ul className="flex flex-col gap-1 font-mono text-xs">
            {history.map((entry, idx) => (
              <li
                key={`${idx}-${entry}`}
                className={idx === history.length - 1 ? 'font-semibold text-indigo-600 dark:text-indigo-300' : ''}
                style={idx === history.length - 1 ? undefined : { color: 'var(--text-secondary)' }}
              >
                {entry}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

