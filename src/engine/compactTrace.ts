import type { TraceFrame } from '../types/trace';

export type StepDetailMode = 'key' | 'milestones' | 'all';

function isComparisonOrReturnLine(lineText: string | undefined): boolean {
  if (!lineText) return false;
  if (/^\s*return\b/.test(lineText)) return true;
  if (/\b(if|else\s+if|while)\b/.test(lineText) && /(===|!==|==|!=|<=|>=|<|>)/.test(lineText)) {
    return true;
  }
  return false;
}

function stateSignature(frame: TraceFrame): string {
  return JSON.stringify({
    s: frame.stack,
    h: frame.heap,
    o: frame.stdout,
  });
}

function milestoneSignature(frame: TraceFrame): string {
  return JSON.stringify({
    fn: frame.stack.map((sf) => sf.fn),
    h: frame.heap,
    o: frame.stdout,
  });
}

function stackShapeSignature(frame: TraceFrame): string {
  return frame.stack.map((sf) => sf.fn).join('>');
}

/**
 * Compacts raw execution-trace frames by removing redundant/no-op steps
 * while preserving every state mutation, call/return, stdout, and comparison.
 */
export function compactTraceFrames(
  frames: TraceFrame[],
  mode: StepDetailMode = 'key',
  code = ''
): TraceFrame[] {
  if (frames.length <= 2) return frames;

  const codeLines = code ? code.split(/\r?\n/) : [];
  const sigs = frames.map(stateSignature);
  const shapes = frames.map(stackShapeSignature);
  const mSigs = mode === 'milestones' ? frames.map(milestoneSignature) : sigs;

  const kept: TraceFrame[] = [];
  let lastSig = '';
  let lastMSig = '';
  let lastLine = -1;
  let lastShape = '';

  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    const sig = sigs[i];
    const mSig = mSigs[i];
    const shape = shapes[i];
    const isFirst = i === 0;
    const isLast = i === frames.length - 1;
    const lineText =
      fr.line > 0 && fr.line <= codeLines.length ? codeLines[fr.line - 1].trim() : undefined;

    if (mode === 'all') {
      if (!isFirst && !isLast && sig === lastSig && fr.line === lastLine) {
        continue;
      }
      kept.push(fr);
      lastSig = sig;
      lastLine = fr.line;
      lastShape = shape;
      continue;
    }

    if (mode === 'milestones') {
      // Only keep structural milestones: call push/pop, heap/array/list/stack/queue mutations, stdout
      if (isFirst || isLast || mSig !== lastMSig || shape !== lastShape) {
        kept.push(fr);
        lastMSig = mSig;
        lastShape = shape;
      }
      continue;
    }

    // 'key' mode: lookahead to skip no-op pre-condition/loop-header lines when next frame has same state
    if (!isFirst && !isLast && sigs[i + 1] === sig && shapes[i + 1] === shape) {
      continue;
    }

    const stateChanged = sig !== lastSig;
    const shapeChanged = shape !== lastShape;
    const isInterestingLine =
      isComparisonOrReturnLine(lineText) && (fr.line !== lastLine || stateChanged);

    if (isFirst || isLast || stateChanged || shapeChanged || isInterestingLine) {
      kept.push(fr);
      lastSig = sig;
      lastLine = fr.line;
      lastShape = shape;
    }
  }

  return kept;
}
