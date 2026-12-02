import {
  isTraceRef,
  type ArrayModel,
  type DetectedScene,
  type HeapEntry,
  type LinkedListModel,
  type LinkedListNodeModel,
  type MathBitsVisual,
  type MathDigitsVisual,
  type MathModel,
  type MathModuloVisual,
  type MathSieveVisual,
  type MathVariableModel,
  type QuestionType,
  type QueueModel,
  type RecursionFrameModel,
  type RecursionModel,
  type StackFrame,
  type StackModel,
  type StringModel,
  type TraceFrame,
  type TracePrimitive,
  type TraceValue,
  type TreeModel,
  type TreeNodeDatum,
  type VizHint,
} from '../types/trace';

const POINTER_NAMES = new Set([
  'i',
  'j',
  'k',
  'l',
  'r',
  'left',
  'right',
  'low',
  'high',
  'lo',
  'hi',
  'beg',
  'mid',
  'start',
  'end',
  'idx',
  'index',
  'minidx',
  'min_idx',
  'maxidx',
  'pivot',
  'ptr',
  'p',
  'p1',
  'p2',
  'slow',
  'fast',
  'top',
  'front',
  'rear',
  'pos',
  'cur',
  'curr',
  'head',
  'tail',
]);

const STACK_NAME_RE = /^(st|stk|stack|callstack|parens)$/i;
const QUEUE_NAME_RE = /^(q|que|queue|deque)$/i;
const SIEVE_NAME_RE = /^(is_?prime|primes?|sieve)$/i;

function extractStringStackVarNames(code: string): Set<string> {
  const vars = new Set<string>();
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(?:push_back|pop_back|deleteCharAt)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    vars.add(m[1]);
  }
  return vars;
}

function extractStringRangeLoops(code: string): Map<string, string> {
  // Maps string variable name -> loop element variable name (e.g. str -> ch)
  const map = new Map<string, string>();
  const cppJavaRe = /\bfor\s*\(\s*(?:const\s+)?(?:char|auto)(?:\s*&)?\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = cppJavaRe.exec(code)) !== null) {
    map.set(m[2], m[1]);
  }
  const jsRe = /\bfor\s*\(\s*(?:(?:const|let|var)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s+of\s+([A-Za-z_][A-Za-z0-9_]*)\s*\)/g;
  while ((m = jsRe.exec(code)) !== null) {
    map.set(m[2], m[1]);
  }
  const pyRe = /\bfor\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/g;
  while ((m = pyRe.exec(code)) !== null) {
    map.set(m[2], m[1]);
  }
  return map;
}

class StringCursorTracker {
  private lastByKey = new Map<string, { strVal: string; idx: number; charSeen: string | null }>();

  resolve(
    stackDepth: number,
    strName: string,
    strVal: string,
    charVar: string,
    charVal: unknown,
    isHeaderOrIterationTick: boolean
  ): number | null {
    if (typeof charVal !== 'string' || charVal.length !== 1) {
      return null;
    }
    const key = `${stackDepth}:${strName}:${charVar}`;
    const prev = this.lastByKey.get(key);
    if (!prev || prev.strVal !== strVal) {
      const idx = strVal.indexOf(charVal);
      if (idx >= 0) {
        this.lastByKey.set(key, { strVal, idx, charSeen: charVal });
        return idx;
      }
      return null;
    }
    if (isHeaderOrIterationTick || prev.charSeen !== charVal) {
      const nextIdx = strVal.indexOf(charVal, prev.idx + 1);
      if (nextIdx >= 0) {
        this.lastByKey.set(key, { strVal, idx: nextIdx, charSeen: charVal });
        return nextIdx;
      }
    }
    return prev.idx;
  }
}

function extractIndexedVarNames(code: string): Map<string, Set<string>> {
  const byArray = new Map<string, Set<string>>();
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*([^\]]+)\s*\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const arrName = m[1];
    const expr = m[2];
    const ids = expr.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) || [];
    let set = byArray.get(arrName);
    if (!set) {
      set = new Set<string>();
      byArray.set(arrName, set);
    }
    for (const id of ids) {
      set.add(id.toLowerCase());
    }
  }
  const loopBoundsRe = /\bwhile\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:<=?|<)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g;
  while ((m = loopBoundsRe.exec(code)) !== null) {
    const v1 = m[1].toLowerCase();
    const v2 = m[2].toLowerCase();
    for (const set of byArray.values()) {
      set.add(v1);
      set.add(v2);
    }
  }
  return byArray;
}

function evalSimpleIndexExpr(expr: string, locals: Record<string, TraceValue>): number | null {
  const cleaned = expr.trim();
  if (/^\d+$/.test(cleaned)) return Number(cleaned);

  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleaned)) {
    const v = locals[cleaned];
    return typeof v === 'number' && Number.isInteger(v) ? v : null;
  }

  const addSub = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*([+-])\s*(\d+)$/);
  if (addSub) {
    const base = locals[addSub[1]];
    if (typeof base !== 'number' || !Number.isInteger(base)) return null;
    const offset = Number(addSub[3]);
    return addSub[2] === '+' ? base + offset : base - offset;
  }

  const twoVars = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*([+-])\s*([A-Za-z_][A-Za-z0-9_]*)$/);
  if (twoVars) {
    const v1 = locals[twoVars[1]];
    const v2 = locals[twoVars[3]];
    if (typeof v1 === 'number' && Number.isInteger(v1) && typeof v2 === 'number' && Number.isInteger(v2)) {
      return twoVars[2] === '+' ? v1 + v2 : v1 - v2;
    }
  }

  return null;
}

function extractLineArrayAccesses(
  sourceLine: string | undefined,
  arrayName: string,
  length: number,
  locals: Record<string, TraceValue>
): { indices: number[]; isComparison: boolean } {
  if (!sourceLine) return { indices: [], isComparison: false };
  const escaped = arrayName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*\\[\\s*([^\\]]+)\\s*\\]`, 'g');
  const indices: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(sourceLine)) !== null) {
    const idx = evalSimpleIndexExpr(m[1], locals);
    if (idx !== null && idx >= 0 && idx < length && !indices.includes(idx)) {
      indices.push(idx);
    }
  }
  const isComparison =
    indices.length > 0 &&
    (/\b(if|while|else\s+if)\b/.test(sourceLine) || /(===|!==|==|!=|<=|>=|<|>)/.test(sourceLine));
  return { indices, isComparison };
}

export function parseVizHints(code: string): VizHint[] {
  const hints: VizHint[] = [];
  const re = /(?:\/\/|#)\s*@viz\s+(array|string|linked-list|stack|queue|tree|math)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    hints.push({
      kind: match[1] as VizHint['kind'],
      varName: match[2],
    });
  }
  return hints;
}

function formatPrimitive(val: TraceValue | undefined): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'object') {
    if ('ref' in val) return `→ ${val.ref}`;
    if ('kind' in val && val.kind === 'undefined') return 'undefined';
  }
  return String(val);
}

function isPrimitive(val: TraceValue | undefined): val is TracePrimitive {
  return (
    val === null ||
    typeof val === 'number' ||
    typeof val === 'string' ||
    typeof val === 'boolean'
  );
}

function extractNodeValue(fields: Record<string, TraceValue>): string {
  for (const key of ['val', 'value', 'data', 'key', 'item', 'id', 'label', 'ch', 'c']) {
    if (key in fields && isPrimitive(fields[key])) {
      return String(fields[key]);
    }
  }
  for (const [k, v] of Object.entries(fields)) {
    if (!['next', 'prev', 'nextNode', 'left', 'right', 'children'].includes(k) && isPrimitive(v)) {
      return String(v);
    }
  }
  return '•';
}

function resolveCollectionItem(
  item: TraceValue,
  heap: Record<string, HeapEntry>,
  allowShortTuple: boolean
): TracePrimitive | undefined {
  if (isPrimitive(item)) {
    if (typeof item === 'string' && /^0x[0-9a-f]{4,}$/i.test(item)) {
      const refEntry = heap[`p_${item}`] ?? heap[item];
      if (refEntry?.kind === 'object') {
        return extractNodeValue(refEntry.fields);
      }
    }
    return item;
  }
  if (isTraceRef(item)) {
    const refEntry = heap[item.ref];
    if (!refEntry) return undefined;
    if (refEntry.kind === 'object') {
      return extractNodeValue(refEntry.fields);
    }
    if (allowShortTuple && refEntry.kind === 'array' && refEntry.items.length > 0 && refEntry.items.length <= 4) {
      const parts = refEntry.items.map((sub) => {
        if (isPrimitive(sub)) {
          if (typeof sub === 'string' && /^0x[0-9a-f]{4,}$/i.test(sub)) {
            const subObj = heap[`p_${sub}`] ?? heap[sub];
            if (subObj?.kind === 'object') return extractNodeValue(subObj.fields);
          }
          return String(sub);
        }
        if (isTraceRef(sub) && heap[sub.ref]?.kind === 'object') {
          return extractNodeValue((heap[sub.ref] as { kind: 'object'; fields: Record<string, TraceValue> }).fields);
        }
        return '•';
      });
      return `(${parts.join(',')})`;
    }
  }
  return undefined;
}

function resolveCollectionItems(
  items: TraceValue[],
  heap: Record<string, HeapEntry>,
  allowShortTuple: boolean
): TracePrimitive[] | null {
  const out: TracePrimitive[] = [];
  for (const item of items) {
    const resolved = resolveCollectionItem(item, heap, allowShortTuple);
    if (resolved === undefined) return null;
    out.push(resolved);
  }
  return out;
}

function formatStackValueShort(val: TraceValue | undefined, heap: Record<string, HeapEntry>): string | null {
  if (val === undefined) return null;
  if (typeof val === 'object' && val !== null && 'kind' in val && val.kind === 'undefined') return null;
  if (val === null) return 'null';
  if (isTraceRef(val)) {
    const entry = heap[val.ref];
    if (!entry) return val.ref;
    if (entry.kind === 'object') {
      return `${entry.typeName}(${extractNodeValue(entry.fields)})`;
    }
    if (entry.kind === 'array') {
      const preview = entry.items.slice(0, 3).map((x) => {
        const res = resolveCollectionItem(x, heap, true);
        return res !== undefined ? String(res) : '…';
      });
      return `[${preview.join(',')}${entry.items.length > 3 ? ',…' : ''}]`;
    }
    return entry.typeName || entry.kind;
  }
  return String(val);
}

function formatFrameSummary(sf: StackFrame, heap: Record<string, HeapEntry>, maxItems = 3): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(sf.locals)) {
    const formatted = formatStackValueShort(v, heap);
    if (formatted !== null) {
      parts.push(`${k}=${formatted}`);
      if (parts.length >= maxItems) break;
    }
  }
  return parts.join(', ');
}

function formatNodeCallValue(sf: StackFrame, heap: Record<string, HeapEntry>): string {
  const entries = Object.entries(sf.locals);
  if (entries.length === 0) return '()';
  const [, v] = entries[0];
  if (v === null) return 'null';
  if (isTraceRef(v)) {
    const entry = heap[v.ref];
    if (entry?.kind === 'object') return extractNodeValue(entry.fields);
    if (entry?.kind === 'array') {
      return `[${entry.items.slice(0, 3).map((x) => (isPrimitive(x) ? String(x) : '…')).join(',')}]`;
    }
  }
  const short = formatStackValueShort(v, heap);
  return short ?? '•';
}

function evalSimpleReturnToken(tok: string, locals: Record<string, TraceValue>): number | null {
  const cleaned = tok.trim();
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleaned) && cleaned in locals) {
    const val = locals[cleaned];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return null;
}

function extractReturnLabelFromLine(lineText: string | undefined, locals: Record<string, TraceValue>): string {
  if (!lineText) return 'return';
  const m = lineText.match(/\breturn\s+([^;]+);?/);
  if (!m) return 'return';
  const expr = m[1].trim();
  if (/^-?\d+(\.\d+)?$/.test(expr) || expr === 'true' || expr === 'false' || expr === 'null' || expr === 'nullptr') {
    return `return ${expr}`;
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(expr) && expr in locals && isPrimitive(locals[expr])) {
    return `return ${String(locals[expr])}`;
  }
  const binMatch = expr.match(/^([A-Za-z_0-9.]+)\s*([+\-*/])\s*([A-Za-z_0-9.]+)$/);
  if (binMatch) {
    const lhs = evalSimpleReturnToken(binMatch[1], locals);
    const rhs = evalSimpleReturnToken(binMatch[3], locals);
    if (lhs !== null && rhs !== null) {
      if (binMatch[2] === '+') return `return ${lhs + rhs}`;
      if (binMatch[2] === '-') return `return ${lhs - rhs}`;
      if (binMatch[2] === '*') return `return ${lhs * rhs}`;
      if (binMatch[2] === '/' && rhs !== 0) return `return ${Math.trunc(lhs / rhs)}`;
    }
  }
  if (expr.length <= 10) return `return ${expr}`;
  return 'return';
}

type ObjectHeapEntry = Extract<HeapEntry, { kind: 'object' }>;

function asObjectEntry(entry: HeapEntry | undefined): ObjectHeapEntry | null {
  return entry && entry.kind === 'object' ? entry : null;
}

function isTreeNode(entry: HeapEntry | undefined): entry is ObjectHeapEntry {
  const obj = asObjectEntry(entry);
  if (!obj) return false;
  const f = obj.fields;
  return 'left' in f || 'right' in f || 'children' in f;
}

function isLinkedListNode(entry: HeapEntry | undefined): entry is ObjectHeapEntry {
  const obj = asObjectEntry(entry);
  if (!obj) return false;
  const f = obj.fields;
  if ('left' in f || 'right' in f || 'children' in f) return false;
  return 'next' in f || 'nextNode' in f;
}

interface CallNode {
  id: string;
  label: string;
  fn: string;
  status: 'active' | 'returned' | 'returning';
  returnLabel?: string;
  lastLine?: number;
  lastLocals?: Record<string, TraceValue>;
  children: CallNode[];
}

function cloneCallTree(
  node: CallNode,
  activeIds: Set<string>,
  returningFromId: string | null
): TreeNodeDatum {
  const status: TreeNodeDatum['status'] =
    node.id === returningFromId
      ? 'returning'
      : activeIds.has(node.id)
        ? 'active'
        : node.status;
  return {
    id: node.id,
    value: node.label,
    pointers: [],
    highlighted: activeIds.has(node.id) || node.id === returningFromId,
    status,
    returnLabel: node.returnLabel,
    children: node.children.map((c) => cloneCallTree(c, activeIds, returningFromId)),
  };
}

class RecursionTracker {
  private roots: CallNode[] = [];
  private activePath: CallNode[] = [];
  private prevDepth = 0;
  private counter = 0;
  private everMultiBranch = false;
  private everRecursed = false;
  private overallMaxDepth = 1;
  private lastPhase: 'building' | 'falling' = 'building';
  private codeLines: string[];

  constructor(allFrames: TraceFrame[], codeLines: string[] = []) {
    this.codeLines = codeLines;
    this.everMultiBranch = this.scanMultiBranch(allFrames);
  }

  hasAnyRecursion(): boolean {
    return this.everRecursed;
  }

  private getRecursiveUserStack(frame: TraceFrame): StackFrame[] {
    return frame.stack.filter(
      (sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>' && sf.fn !== 'main'
    );
  }

  private scanMultiBranch(frames: TraceFrame[]): boolean {
    let activeCount = 0;
    const childCounts: number[] = [];
    let prevD = 0;
    let foundMulti = false;

    for (const fr of frames) {
      const fullUserLen = fr.stack.filter(
        (sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>'
      ).length;
      if (fullUserLen > this.overallMaxDepth) this.overallMaxDepth = fullUserLen;
      const st = this.getRecursiveUserStack(fr);
      const fnCounts = new Map<string, number>();
      for (const sf of st) {
        const nextCount = (fnCounts.get(sf.fn) ?? 0) + 1;
        fnCounts.set(sf.fn, nextCount);
        if (nextCount >= 2) this.everRecursed = true;
      }
      const d = st.length;
      if (d > prevD) {
        for (let k = prevD; k < d; k++) {
          if (activeCount > 0 && childCounts.length >= activeCount) {
            childCounts[activeCount - 1] += 1;
            if (childCounts[activeCount - 1] >= 2) foundMulti = true;
          }
          childCounts.push(0);
          activeCount++;
        }
      } else if (d < prevD) {
        while (activeCount > d && activeCount > 0) {
          childCounts.pop();
          activeCount--;
        }
      }
      prevD = d;
    }
    return foundMulti;
  }

  getMaxDepth(): number {
    return this.overallMaxDepth;
  }

  nextPhase(userDepth: number, prevUserDepth: number, sourceLine?: string): 'building' | 'falling' {
    if (userDepth > prevUserDepth) {
      this.lastPhase = 'building';
    } else if (userDepth < prevUserDepth) {
      this.lastPhase = 'falling';
    } else if (sourceLine && /^\s*return\b/.test(sourceLine)) {
      this.lastPhase = 'falling';
    }
    return this.lastPhase;
  }

  step(frame: TraceFrame): TreeModel | null {
    const st = this.getRecursiveUserStack(frame);
    const d = st.length;
    let returningEdge: TreeModel['returningEdge'] = null;

    if (d > this.prevDepth) {
      for (let idx = this.prevDepth; idx < d; idx++) {
        const sf = st[idx];
        const node: CallNode = {
          id: `call_${++this.counter}`,
          label: formatNodeCallValue(sf, frame.heap),
          fn: sf.fn,
          status: 'active',
          lastLine: frame.line,
          lastLocals: sf.locals,
          children: [],
        };
        if (this.activePath.length > 0) {
          this.activePath[this.activePath.length - 1].children.push(node);
        } else {
          this.roots.push(node);
        }
        this.activePath.push(node);
      }
    } else if (d < this.prevDepth) {
      let lastPopped: CallNode | undefined;
      while (this.activePath.length > d) {
        const popped = this.activePath.pop();
        if (popped) {
          const lineTxt =
            popped.lastLine && popped.lastLine <= this.codeLines.length
              ? this.codeLines[popped.lastLine - 1].trim()
              : undefined;
          popped.returnLabel = extractReturnLabelFromLine(lineTxt, popped.lastLocals ?? {});
          popped.status = 'returned';
          lastPopped = popped;
        }
      }
      if (lastPopped && this.activePath.length > 0) {
        const parent = this.activePath[this.activePath.length - 1];
        returningEdge = {
          fromId: lastPopped.id,
          toId: parent.id,
          label: lastPopped.returnLabel ?? 'return',
        };
      }
    }

    if (this.activePath.length > 0 && st.length > 0) {
      const top = this.activePath[this.activePath.length - 1];
      top.lastLine = frame.line;
      top.lastLocals = st[st.length - 1].locals;
    }

    this.prevDepth = d;
    if (!this.everMultiBranch || !this.everRecursed || this.roots.length === 0) return null;

    const rootNode = this.roots[this.roots.length - 1];
    const activeIds = new Set(this.activePath.map((n) => n.id));
    return {
      id: `rectree_${rootNode.id}`,
      name: `${rootNode.fn}(...) recursion tree`,
      kind: 'recursion',
      root: cloneCallTree(rootNode, activeIds, returningEdge?.fromId ?? null),
      returningEdge,
    };
  }
}

/**
 * Maintains stable item IDs across frames for an array so Framer Motion
 * can animate swaps smoothly with `layoutId`.
 */
export class ArrayItemTracker {
  private prevValuesByArray = new Map<string, TracePrimitive[]>();
  private prevIdsByArray = new Map<string, string[]>();

  reset() {
    this.prevValuesByArray.clear();
    this.prevIdsByArray.clear();
  }

  track(
    arrayKey: string,
    values: TracePrimitive[]
  ): { itemIds: string[]; swappedIndices: [number, number] | null; writtenIndex: number | null } {
    const prevVals = this.prevValuesByArray.get(arrayKey);
    const prevIds = this.prevIdsByArray.get(arrayKey);

    if (!prevVals || !prevIds || prevVals.length !== values.length) {
      const freshIds = values.map((_, idx) => `${arrayKey}_el_${idx}`);
      this.prevValuesByArray.set(arrayKey, [...values]);
      this.prevIdsByArray.set(arrayKey, [...freshIds]);
      return { itemIds: freshIds, swappedIndices: null, writtenIndex: null };
    }

    const diffs: number[] = [];
    for (let i = 0; i < values.length; i++) {
      if (values[i] !== prevVals[i]) diffs.push(i);
    }

    const nextIds = [...prevIds];
    let swappedIndices: [number, number] | null = null;
    let writtenIndex: number | null = null;

    if (diffs.length === 2) {
      const [a, b] = diffs;
      if (prevVals[a] === values[b] && prevVals[b] === values[a]) {
        swappedIndices = [a, b];
        const tmp = nextIds[a];
        nextIds[a] = nextIds[b];
        nextIds[b] = tmp;
      }
    } else if (diffs.length === 1) {
      writtenIndex = diffs[0];
    }

    this.prevValuesByArray.set(arrayKey, [...values]);
    this.prevIdsByArray.set(arrayKey, [...nextIds]);
    return { itemIds: nextIds, swappedIndices, writtenIndex };
  }
}

class MathHistoryTracker {
  private entries: string[] = [];

  push(line: number, text: string) {
    const item = `L${line}: ${text}`;
    if (this.entries[this.entries.length - 1] !== item) {
      this.entries.push(item);
      if (this.entries.length > 6) this.entries.shift();
    }
  }

  snapshot(): string[] {
    return [...this.entries];
  }
}

function substituteFormula(
  sourceLine: string | undefined,
  prevLocals: Record<string, TraceValue>,
  currLocals: Record<string, TraceValue>
): string | null {
  if (!sourceLine) return null;
  // Match assignment or return or condition with arithmetic/bitwise ops
  const hasMathOp = /(%|\/\/|>>|<<|&|\||\^|\*|\/|\+|-|Math\.)/.test(sourceLine);
  if (!hasMathOp) return null;

  const cleaned = sourceLine
    .replace(/^(?:const|let|var|int|long(?:\s+long)?|double|float|bool)\s+/, '')
    .replace(/;\s*$/, '')
    .trim();

  const assignMatch = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(=|>>=|<<=|\+=|-=|\*=|\/=|%=)\s*(.+)$/);
  if (assignMatch) {
    const [, lhs, op, rhs] = assignMatch;
    const subRhs = rhs.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (id) => {
      const val = id in prevLocals ? prevLocals[id] : currLocals[id];
      return isPrimitive(val) && typeof val === 'number' ? String(val) : id;
    });
    const newVal = currLocals[lhs];
    const rhsDisplay = op === '=' ? subRhs : `${isPrimitive(prevLocals[lhs]) ? String(prevLocals[lhs]) : lhs} ${op.slice(0, -1)} ${subRhs}`;
    if (isPrimitive(newVal) && newVal !== null) {
      return `${lhs} = ${rhsDisplay} → ${String(newVal)}`;
    }
    return `${lhs} = ${rhsDisplay}`;
  }

  return cleaned.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (id) => {
    const val = id in currLocals ? currLocals[id] : prevLocals[id];
    return isPrimitive(val) && typeof val === 'number' ? String(val) : id;
  });
}

function detectModuloVisual(
  sourceLine: string | undefined,
  prevLocals: Record<string, TraceValue>,
  currLocals: Record<string, TraceValue>
): MathModuloVisual | null {
  if (!sourceLine) return null;
  const m = sourceLine.match(/\b([A-Za-z_][A-Za-z0-9_]*)\s*%\s*([A-Za-z_][A-Za-z0-9_]*|\d+)/);
  if (!m) return null;
  const aRaw = m[1] in prevLocals ? prevLocals[m[1]] : currLocals[m[1]];
  const bRaw = /^\d+$/.test(m[2])
    ? Number(m[2])
    : m[2] in prevLocals
      ? prevLocals[m[2]]
      : currLocals[m[2]];
  if (
    typeof aRaw === 'number' &&
    typeof bRaw === 'number' &&
    Number.isInteger(aRaw) &&
    Number.isInteger(bRaw) &&
    aRaw >= 0 &&
    bRaw > 0 &&
    bRaw <= 100000
  ) {
    return {
      dividend: aRaw,
      divisor: bRaw,
      quotient: Math.floor(aRaw / bRaw),
      remainder: aRaw % bRaw,
    };
  }
  return null;
}

export function detectSceneForFrames(
  frames: TraceFrame[],
  hints: VizHint[] = [],
  code = '',
  questionType: QuestionType = 'auto'
): DetectedScene[] {
  const tracker = new ArrayItemTracker();
  const codeLines = code ? code.split(/\r?\n/) : [];
  const recTracker = new RecursionTracker(frames, codeLines);
  const mathHistory = new MathHistoryTracker();
  const indexedVarsByArray = code ? extractIndexedVarNames(code) : new Map<string, Set<string>>();
  const stringStackVars = code ? extractStringStackVarNames(code) : new Set<string>();
  const stringRangeLoops = code ? extractStringRangeLoops(code) : new Map<string, string>();
  const stringCursors = new StringCursorTracker();
  const scenes: DetectedScene[] = [];
  for (let i = 0; i < frames.length; i++) {
    scenes.push(
      detectScene(
        frames[i],
        i > 0 ? frames[i - 1] : null,
        hints,
        tracker,
        codeLines,
        indexedVarsByArray,
        recTracker,
        code,
        mathHistory,
        questionType,
        stringStackVars,
        stringRangeLoops,
        stringCursors
      )
    );
  }
  return scenes;
}

export function detectScene(
  frame: TraceFrame | undefined,
  prevFrame: TraceFrame | null,
  hints: VizHint[] = [],
  tracker?: ArrayItemTracker,
  codeLines: string[] = [],
  indexedVarsByArray: Map<string, Set<string>> = new Map(),
  recTracker?: RecursionTracker,
  fullCode = '',
  mathHistory?: MathHistoryTracker,
  questionType: QuestionType = 'auto',
  stringStackVars: Set<string> = new Set(),
  stringRangeLoops: Map<string, string> = new Map(),
  stringCursors?: StringCursorTracker
): DetectedScene {
  if (!frame) {
    return {
      arrays: [],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      recursion: null,
      math: null,
      actionSummary: [],
    };
  }

  const rawSourceLine =
    frame.line > 0 && frame.line <= codeLines.length ? codeLines[frame.line - 1].trim() : undefined;

  const hintByVar = new Map<string, VizHint['kind']>();
  for (const h of hints) hintByVar.set(h.varName, h.kind);

  // Collect locals from active (topmost) stack frame down so inner parameter names
  // (e.g. `height`) always take priority over outer caller/wrapper aliases (`__arg_0`).
  const locals: Record<string, TraceValue> = {};
  for (let i = frame.stack.length - 1; i >= 0; i--) {
    for (const [k, v] of Object.entries(frame.stack[i].locals)) {
      if (!(k in locals)) locals[k] = v;
    }
  }
  const prevLocals: Record<string, TraceValue> = {};
  if (prevFrame) {
    for (let i = prevFrame.stack.length - 1; i >= 0; i--) {
      for (const [k, v] of Object.entries(prevFrame.stack[i].locals)) {
        if (!(k in prevLocals)) prevLocals[k] = v;
      }
    }
  }

  const heap = frame.heap || {};
  const prevHeap = prevFrame?.heap || {};
  const actionSummary: string[] = [];
  const claimedHeapIds = new Set<string>();

  // 1. Detect Data-Structure Trees (TreeNode with left/right/children) first so Call Stack knows if this is a tree question
  const trees: TreeModel[] = [];
  const treeRoots: Array<{ varName: string; rootId: string }> = [];
  const treeNodeRefs = new Map<string, string[]>();

  for (const [varName, val] of Object.entries(locals)) {
    if (isTraceRef(val) && isTreeNode(heap[val.ref])) {
      const existing = treeNodeRefs.get(val.ref) || [];
      existing.push(varName);
      treeNodeRefs.set(val.ref, existing);
      treeRoots.push({ varName, rootId: val.ref });
    }
  }

  const reachableFrom = (startId: string): Set<string> => {
    const seen = new Set<string>();
    const q = [startId];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const entry = heap[cur];
      if (!isTreeNode(entry)) continue;
      for (const key of ['left', 'right']) {
        const child = entry.fields[key];
        if (isTraceRef(child)) q.push(child.ref);
      }
      const ch = entry.fields.children;
      if (isTraceRef(ch) && heap[ch.ref]?.kind === 'array') {
        const arr = heap[ch.ref] as Extract<HeapEntry, { kind: 'array' }>;
        for (const item of arr.items) {
          if (isTraceRef(item)) q.push(item.ref);
        }
      }
    }
    return seen;
  };

  const rootReachSets = new Map<string, Set<string>>();
  for (const { rootId } of treeRoots) {
    if (!rootReachSets.has(rootId)) {
      rootReachSets.set(rootId, reachableFrom(rootId));
    }
  }

  const renderedTreeRoots = new Set<string>();
  for (const { varName, rootId } of treeRoots) {
    let isChildOfAnother = false;
    for (const [otherId, reach] of rootReachSets.entries()) {
      if (otherId !== rootId && reach.has(rootId) && !rootReachSets.get(rootId)?.has(otherId)) {
        isChildOfAnother = true;
        break;
      }
    }
    if (isChildOfAnother || renderedTreeRoots.has(rootId)) continue;
    renderedTreeRoots.add(rootId);

    const visitedInTree = new Set<string>();
    const buildTreeDatum = (id: string, side?: 'left' | 'right' | 'child'): TreeNodeDatum | null => {
      if (visitedInTree.has(id)) return null;
      const entry = heap[id];
      if (!isTreeNode(entry)) return null;
      visitedInTree.add(id);
      claimedHeapIds.add(id);

      const children: TreeNodeDatum[] = [];
      const leftRef = entry.fields.left;
      const rightRef = entry.fields.right;
      if (isTraceRef(leftRef)) {
        const c = buildTreeDatum(leftRef.ref, 'left');
        if (c) children.push(c);
      }
      if (isTraceRef(rightRef)) {
        const c = buildTreeDatum(rightRef.ref, 'right');
        if (c) children.push(c);
      }
      const chRef = entry.fields.children;
      if (isTraceRef(chRef) && heap[chRef.ref]?.kind === 'array') {
        claimedHeapIds.add(chRef.ref);
        const arr = heap[chRef.ref] as Extract<HeapEntry, { kind: 'array' }>;
        for (const item of arr.items) {
          if (isTraceRef(item)) {
            const c = buildTreeDatum(item.ref, 'child');
            if (c) children.push(c);
          }
        }
      }

      const ptrs = treeNodeRefs.get(id) || [];
      return {
        id,
        value: extractNodeValue(entry.fields),
        children,
        side,
        pointers: ptrs,
        highlighted: ptrs.some((p) => p !== varName),
      };
    };

    trees.push({
      id: `tree_${rootId}`,
      name: varName,
      kind: 'data',
      root: buildTreeDatum(rootId),
    });
  }

  // 2. Detect Recursion Call Stack + Multi-Branch Call Tree (only shown for recursion and tree questions)
  const callTreeModel = recTracker ? recTracker.step(frame) : null;
  let recursion: RecursionModel | null = null;
  const userStack = frame.stack.filter(
    (sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>'
  );
  const prevUserStackLen = prevFrame
    ? prevFrame.stack.filter((sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>').length
    : 0;

  const fnCounts = new Map<string, number>();
  for (const sf of userStack) {
    fnCounts.set(sf.fn, (fnCounts.get(sf.fn) ?? 0) + 1);
  }
  const hasDirectRecursion = Array.from(fnCounts.values()).some((c) => c >= 2);
  const traceHasRecursion =
    (recTracker?.hasAnyRecursion() ?? false) || hasDirectRecursion || callTreeModel !== null;
  const isTreeQuestion = trees.length > 0 || questionType === 'tree';
  const showCallStack =
    callTreeModel !== null ||
    (questionType === 'recursion' && userStack.length >= 1) ||
    (traceHasRecursion && userStack.length >= 1) ||
    (isTreeQuestion && userStack.length >= 1);

  if (showCallStack) {
    const hasRecursion = hasDirectRecursion || callTreeModel !== null;
    const rFrames: RecursionFrameModel[] = userStack.map((sf, idx) => ({
      depth: idx + 1,
      fn: sf.fn,
      summary: formatFrameSummary(sf, heap),
      isActive: idx === userStack.length - 1,
      isRecursive: (fnCounts.get(sf.fn) ?? 0) >= 2,
    }));
    let op: RecursionModel['op'] = null;
    if (prevFrame) {
      if (userStack.length > prevUserStackLen) op = 'push';
      else if (userStack.length < prevUserStackLen) op = 'pop';
    }
    const recDepthNow = userStack.filter((sf) => sf.fn !== 'main').length;
    const prevRecDepth = prevFrame
      ? prevFrame.stack.filter(
          (sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>' && sf.fn !== 'main'
        ).length
      : 0;
    const phase: 'building' | 'falling' = recTracker
      ? recTracker.nextPhase(recDepthNow, prevRecDepth, rawSourceLine)
      : op === 'pop'
        ? 'falling'
        : 'building';
    const maxDepth = Math.max(userStack.length, recTracker?.getMaxDepth() ?? 1);
    recursion = {
      frames: rFrames,
      hasRecursion,
      hasMultiBranch: callTreeModel !== null,
      op,
      phase,
      maxDepth,
      callTree: callTreeModel,
    };
  }

  // 3. Detect Linked Lists
  const linkedLists: LinkedListModel[] = [];
  const listNodePtrs = new Map<string, string[]>();
  const listCandidates: Array<{ varName: string; nodeId: string }> = [];

  for (const [varName, val] of Object.entries(locals)) {
    if (isTraceRef(val) && isLinkedListNode(heap[val.ref])) {
      if (!/^__arg_\d+$/.test(varName)) {
        const list = listNodePtrs.get(val.ref) || [];
        list.push(varName);
        listNodePtrs.set(val.ref, list);
      }
      listCandidates.push({ varName, nodeId: val.ref });
    }
  }

  const listReach = new Map<string, Set<string>>();
  for (const { nodeId } of listCandidates) {
    if (listReach.has(nodeId)) continue;
    const seen = new Set<string>();
    let cur: string | null = nodeId;
    while (cur && !seen.has(cur) && seen.size < 50) {
      seen.add(cur);
      const entry: HeapEntry | undefined = heap[cur];
      if (!isLinkedListNode(entry)) break;
      const nextVal: TraceValue | undefined = entry.fields.next ?? entry.fields.nextNode;
      cur = isTraceRef(nextVal) ? nextVal.ref : null;
    }
    listReach.set(nodeId, seen);
  }

  const renderedListNodes = new Set<string>();
  const orderedCandidates = [...listCandidates].sort((a, b) => {
    const score = (n: string) => {
      if (/^__arg_\d+$/.test(n)) return 3;
      if (/^(result|newHead|ans|merged|res)$/i.test(n)) return 0;
      if (/^(head|root|list|l\d*|dummy|prev)$/i.test(n)) return 1;
      return 2;
    };
    const scoreDiff = score(a.varName) - score(b.varName);
    if (scoreDiff !== 0) return scoreDiff;
    return (listReach.get(b.nodeId)?.size ?? 0) - (listReach.get(a.nodeId)?.size ?? 0);
  });

  for (const { varName, nodeId } of orderedCandidates) {
    if (renderedListNodes.has(nodeId)) continue;
    let subsumed = false;
    for (const [otherId, reach] of listReach.entries()) {
      if (otherId !== nodeId && reach.has(nodeId) && !listReach.get(nodeId)?.has(otherId)) {
        subsumed = true;
        break;
      }
    }
    if (subsumed) continue;

    const nodes: LinkedListNodeModel[] = [];
    const seen = new Set<string>();
    let cur: string | null = nodeId;
    let hasCycle = false;

    while (cur && nodes.length < 50) {
      if (seen.has(cur)) {
        hasCycle = true;
        break;
      }
      const entry: HeapEntry | undefined = heap[cur];
      if (!isLinkedListNode(entry)) break;
      seen.add(cur);
      renderedListNodes.add(cur);
      claimedHeapIds.add(cur);

      const nextVal: TraceValue | undefined = entry.fields.next ?? entry.fields.nextNode;
      const prevVal: TraceValue | undefined = entry.fields.prev;
      const nextId: string | null = isTraceRef(nextVal) ? nextVal.ref : null;
      const prevId = isTraceRef(prevVal) ? prevVal.ref : null;
      const ptrs = listNodePtrs.get(cur) || [];

      nodes.push({
        id: cur,
        value: extractNodeValue(entry.fields),
        nextId,
        prevId,
        pointers: ptrs,
        highlighted: ptrs.some((p) => p !== varName),
      });
      cur = nextId;
    }

    if (nodes.length > 0) {
      linkedLists.push({
        id: `list_${nodeId}`,
        name: varName,
        nodes,
        hasCycle,
      });
    }
  }

  // 4. Detect Stacks, Queues, Sieve Grids, Arrays, and Strings
  const stacks: StackModel[] = [];
  const queues: QueueModel[] = [];
  const arrays: ArrayModel[] = [];
  const strings: StringModel[] = [];
  const seenArrayIds = new Set<string>();
  let sieveVisual: MathSieveVisual | null = null;

  for (const [varName, val] of Object.entries(locals)) {
    if (!isTraceRef(val)) continue;
    if (claimedHeapIds.has(val.ref) || seenArrayIds.has(val.ref)) continue;
    const entry = heap[val.ref];
    if (!entry || entry.kind !== 'array') continue;
    // Skip empty CLI boilerplate parameter `args` (e.g., Java main(String[] args))
    if (varName === 'args' && entry.items.length === 0 && !hintByVar.has(varName)) continue;

    const hint = hintByVar.get(varName);
    const typeLow = (entry.typeName || '').toLowerCase();

    const treatAsStack =
      questionType === 'stack'
        ? hint !== 'array' && hint !== 'queue'
        : questionType === 'auto' &&
          (hint === 'stack' || typeLow === 'stack' || (hint !== 'array' && hint !== 'queue' && STACK_NAME_RE.test(varName)));

    const treatAsQueue =
      !treatAsStack &&
      (questionType === 'queue'
        ? hint !== 'array' && hint !== 'stack'
        : questionType === 'auto' &&
          (hint === 'queue' || typeLow === 'queue' || typeLow.includes('deque') || (hint !== 'array' && QUEUE_NAME_RE.test(varName))));

    const resolved = resolveCollectionItems(entry.items, heap, treatAsStack || treatAsQueue);
    if (resolved === null) continue;

    seenArrayIds.add(val.ref);
    const values = resolved;

    if (
      !sieveVisual &&
      questionType !== 'array' &&
      questionType !== 'stack' &&
      questionType !== 'queue' &&
      SIEVE_NAME_RE.test(varName) &&
      values.length > 1 &&
      values.every((v) => typeof v === 'boolean' || v === 0 || v === 1)
    ) {
      const mIdx = typeof locals.m === 'number' ? locals.m : typeof locals.j === 'number' ? locals.j : typeof locals.p === 'number' ? locals.p : null;
      sieveVisual = {
        name: varName,
        items: values.slice(0, 60).map((v, idx) => ({ index: idx, isPrime: Boolean(v) })),
        activeIndex: mIdx !== null && mIdx >= 0 && mIdx < values.length ? mIdx : null,
      };
      continue;
    }

    const prevVal = prevLocals[varName];
    const prevEntry = isTraceRef(prevVal) ? prevHeap[prevVal.ref] : undefined;
    const prevLen = prevEntry && prevEntry.kind === 'array' ? prevEntry.items.length : null;

    if (treatAsStack) {
      let op: StackModel['op'] = null;
      if (prevLen !== null) {
        if (values.length > prevLen) {
          op = 'push';
          actionSummary.push(`Push ${values[values.length - 1]} onto ${varName}`);
        } else if (values.length < prevLen) {
          op = 'pop';
          actionSummary.push(`Pop from ${varName}`);
        }
      }
      stacks.push({ id: val.ref, name: varName, items: values, op });
      continue;
    }

    if (treatAsQueue) {
      let op: QueueModel['op'] = null;
      if (prevLen !== null) {
        if (values.length > prevLen) {
          op = 'enqueue';
          actionSummary.push(`Enqueue ${values[values.length - 1]} to ${varName}`);
        } else if (values.length < prevLen) {
          op = 'dequeue';
          actionSummary.push(`Dequeue from ${varName}`);
        }
      }
      queues.push({ id: val.ref, name: varName, items: values, op });
      continue;
    }

    const discoveredVars = indexedVarsByArray.get(varName);
    const pointers: ArrayModel['pointers'] = [];
    for (const [pName, pVal] of Object.entries(locals)) {
      if (typeof pVal === 'number' && Number.isInteger(pVal)) {
        const lower = pName.toLowerCase();
        if (
          (POINTER_NAMES.has(lower) ||
            lower.endsWith('idx') ||
            lower.endsWith('index') ||
            (discoveredVars?.has(lower) ?? false)) &&
          pVal >= 0 &&
          pVal < values.length
        ) {
          pointers.push({ name: pName, index: pVal });
        }
      }
    }

    const tracked = tracker
      ? tracker.track(varName, values)
      : {
          itemIds: values.map((_, idx) => `${varName}_el_${idx}`),
          swappedIndices: null,
          writtenIndex: null,
        };

    const lineAccess = extractLineArrayAccesses(rawSourceLine, varName, values.length, locals);
    const comparedIndices = lineAccess.isComparison ? lineAccess.indices : [];
    const comparePair: [number, number] | null =
      comparedIndices.length >= 2 ? [comparedIndices[0], comparedIndices[1]] : null;

    const highlights = new Set<number>([
      ...pointers.map((p) => p.index),
      ...lineAccess.indices,
    ]);
    if (tracked.swappedIndices) {
      highlights.add(tracked.swappedIndices[0]);
      highlights.add(tracked.swappedIndices[1]);
      const [a, b] = tracked.swappedIndices;
      actionSummary.push(`Swap ${varName}[${a}] ↔ ${varName}[${b}] (${values[a]} ↔ ${values[b]})`);
    } else if (tracked.writtenIndex !== null) {
      highlights.add(tracked.writtenIndex);
      actionSummary.push(`Update ${varName}[${tracked.writtenIndex}] = ${values[tracked.writtenIndex]}`);
    } else if (comparePair) {
      actionSummary.push(
        `Compare ${varName}[${comparePair[0]}] (${values[comparePair[0]]}) vs ${varName}[${comparePair[1]}] (${values[comparePair[1]]})`
      );
    } else if (comparedIndices.length === 1) {
      const idx = comparedIndices[0];
      actionSummary.push(`Check ${varName}[${idx}] = ${values[idx]}`);
    }

    arrays.push({
      id: val.ref,
      name: varName,
      values,
      itemIds: tracked.itemIds,
      pointers,
      highlights: Array.from(highlights),
      comparedIndices,
      comparePair,
      swappedIndices: tracked.swappedIndices,
      writtenIndex: tracked.writtenIndex,
    });
  }

  // 4B. Detect String-as-Stack (push_back/pop_back, StringBuilder/stack) & String Character Arrays
  const topStackFrame = frame.stack.length > 0 ? frame.stack[frame.stack.length - 1] : null;
  const prevTopStackFrame =
    prevFrame && prevFrame.stack.length > 0 ? prevFrame.stack[prevFrame.stack.length - 1] : null;
  const sameCallFrame =
    prevTopStackFrame !== null &&
    topStackFrame !== null &&
    prevFrame?.stack.length === frame.stack.length &&
    prevTopStackFrame.fn === topStackFrame.fn;

  const claimedStringVars = new Set<string>();
  const stackVarsPool: Array<[string, TraceValue]> = topStackFrame
    ? Object.entries(topStackFrame.locals)
    : Object.entries(locals);

  for (const [varName, val] of stackVarsPool) {
    if (typeof val !== 'string') continue;
    if (/^__arg_\d+$/.test(varName)) continue;
    if (questionType === 'string') continue;
    const hint = hintByVar.get(varName);
    const isStringStack =
      hint === 'stack' ||
      (hint !== 'array' &&
        hint !== 'string' &&
        hint !== 'queue' &&
        (STACK_NAME_RE.test(varName) || stringStackVars.has(varName)));

    if (!isStringStack && !(questionType === 'stack' && stacks.length === 0 && varName.length > 1)) {
      continue;
    }

    claimedStringVars.add(varName);
    const items = val.split('');
    const prevStr =
      sameCallFrame && prevTopStackFrame && typeof prevTopStackFrame.locals[varName] === 'string'
        ? (prevTopStackFrame.locals[varName] as string)
        : null;
    let op: StackModel['op'] = null;
    if (prevStr !== null) {
      if (val.length > prevStr.length) {
        op = 'push';
        actionSummary.push(`Push '${val.slice(-1)}' onto ${varName}`);
      } else if (
        val.length < prevStr.length &&
        (prevStr.length - val.length === 1 || /pop/i.test(rawSourceLine || ''))
      ) {
        op = 'pop';
        actionSummary.push(`Pop '${prevStr.slice(-1)}' from ${varName}`);
      }
    }
    stacks.push({ id: `strstk_${varName}`, name: varName, items, op });
  }

  // Render active string variables (excluding 1-char scalars & string-stacks) in StringVisualizer
  const hasTopLevelStrings = stackVarsPool.some(
    ([vn, v]) => typeof v === 'string' && !claimedStringVars.has(vn) && v.length >= 2 && !/^__arg_\d+$/.test(vn)
  );
  const stringCandidates = hasTopLevelStrings ? stackVarsPool : Object.entries(locals);
  const hasNonStringDS =
    arrays.length > 0 || queues.length > 0 || linkedLists.length > 0 || trees.length > 0;

  for (const [varName, val] of stringCandidates) {
    if (typeof val !== 'string') continue;
    if (claimedStringVars.has(varName) || /^__arg_\d+$/.test(varName)) continue;
    if (val === 'Infinity' || val === '-Infinity' || val === 'NaN' || val.startsWith('typing.')) {
      continue;
    }
    const hint = hintByVar.get(varName);
    if (hint === 'stack' || hint === 'queue' || hint === 'linked-list' || hint === 'tree' || hint === 'math') {
      continue;
    }
    if (fullCode && !hint) {
      const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp(`\\b${escaped}\\b`).test(fullCode)) continue;
    }
    if (val.length < 2 && hint !== 'string' && hint !== 'array' && questionType !== 'string') continue;

    const isReferencedString =
      questionType === 'string' ||
      hint === 'string' ||
      hint === 'array' ||
      indexedVarsByArray.has(varName) ||
      stringRangeLoops.has(varName) ||
      (stacks.length > 0 && varName in (topStackFrame?.locals ?? {})) ||
      (!hasNonStringDS && !recursion);

    if (!isReferencedString) continue;

    const chars = val.split('');
    const discoveredVars = indexedVarsByArray.get(varName);
    const pointers: ArrayModel['pointers'] = [];
    const curLocals = topStackFrame?.locals ?? locals;

    for (const [pName, pVal] of Object.entries(curLocals)) {
      if (typeof pVal === 'number' && Number.isInteger(pVal)) {
        const lower = pName.toLowerCase();
        if (
          (POINTER_NAMES.has(lower) ||
            lower.endsWith('idx') ||
            lower.endsWith('index') ||
            (discoveredVars?.has(lower) ?? false)) &&
          pVal >= 0 &&
          pVal < chars.length
        ) {
          pointers.push({ name: pName, index: pVal });
        }
      }
    }

    const rangeCharVar = stringRangeLoops.get(varName);
    if (rangeCharVar && rangeCharVar in curLocals && stringCursors) {
      const charVal = curLocals[rangeCharVar];
      const prevRangeCharVal = prevTopStackFrame?.locals[rangeCharVar];
      const isHeaderTick =
        sameCallFrame &&
        rawSourceLine !== undefined &&
        /\bfor\b/.test(rawSourceLine) &&
        prevTopStackFrame?.locals[rangeCharVar] !== undefined &&
        prevFrame?.line !== frame.line;
      const idx = stringCursors.resolve(
        frame.stack.length,
        varName,
        val,
        rangeCharVar,
        charVal,
        Boolean(isHeaderTick && prevRangeCharVal === charVal)
      );
      if (idx !== null && idx >= 0 && idx < chars.length) {
        pointers.push({ name: rangeCharVar, index: idx });
      }
    }

    const lineAccess = extractLineArrayAccesses(rawSourceLine, varName, chars.length, curLocals);
    const comparedIndices = lineAccess.isComparison ? lineAccess.indices : [];
    const comparePair: [number, number] | null =
      comparedIndices.length >= 2 ? [comparedIndices[0], comparedIndices[1]] : null;

    let writtenIndex: number | null = null;
    const prevStr =
      sameCallFrame && prevTopStackFrame && typeof prevTopStackFrame.locals[varName] === 'string'
        ? (prevTopStackFrame.locals[varName] as string)
        : null;
    if (prevStr !== null && prevStr.length === val.length && prevStr !== val) {
      const diffs: number[] = [];
      for (let i = 0; i < val.length; i++) {
        if (val[i] !== prevStr[i]) diffs.push(i);
      }
      if (diffs.length === 1) writtenIndex = diffs[0];
    }

    // Detect sliding-window bounds when paired bounds pointers exist
    let windowRange: [number, number] | null = null;
    const ptrByLowName = new Map(pointers.map((p) => [p.name.toLowerCase(), p.index]));
    for (const [loName, hiName] of [
      ['left', 'right'],
      ['l', 'r'],
      ['start', 'end'],
      ['low', 'high'],
      ['lo', 'hi'],
    ]) {
      const loIdx = ptrByLowName.get(loName);
      const hiIdx = ptrByLowName.get(hiName);
      if (loIdx !== undefined && hiIdx !== undefined && loIdx <= hiIdx) {
        windowRange = [loIdx, hiIdx];
        break;
      }
    }

    const highlights = Array.from(
      new Set<number>([
        ...pointers.map((p) => p.index),
        ...lineAccess.indices,
        ...(writtenIndex !== null ? [writtenIndex] : []),
      ])
    );

    if (writtenIndex !== null) {
      actionSummary.push(`Update ${varName}[${writtenIndex}] = '${chars[writtenIndex]}'`);
    } else if (comparePair) {
      actionSummary.push(
        `Compare ${varName}[${comparePair[0]}] ('${chars[comparePair[0]]}') vs ${varName}[${comparePair[1]}] ('${chars[comparePair[1]]}')`
      );
    } else if (comparedIndices.length === 1) {
      const idx = comparedIndices[0];
      actionSummary.push(`Check ${varName}[${idx}] = '${chars[idx]}'`);
    }

    strings.push({
      id: `str_${varName}`,
      name: varName,
      chars,
      pointers,
      highlights,
      comparePair,
      writtenIndex,
      windowRange,
      fullValue: val,
    });
  }

  if (prevFrame) {
    for (const [k, v] of Object.entries(locals)) {
      if (!(k in prevLocals)) {
        if (isPrimitive(v)) actionSummary.push(`Init ${k} = ${formatPrimitive(v)}`);
      } else {
        const pv = prevLocals[k];
        if (JSON.stringify(pv) !== JSON.stringify(v) && isPrimitive(v)) {
          actionSummary.push(`${k}: ${formatPrimitive(pv)} → ${formatPrimitive(v)}`);
        }
      }
    }
  }

  // 5. Detect Math Visualizer Scene (Pure Math, Modulo/GCD, Digits, Bitwise, Sieve)
  let math: MathModel | null = null;
  const scalarVars: MathVariableModel[] = [];
  for (const [k, v] of Object.entries(locals)) {
    if (isPrimitive(v) && (typeof v === 'number' || typeof v === 'boolean')) {
      const pv = prevLocals[k];
      const prevPrim = isPrimitive(pv) ? pv : undefined;
      const changed = prevFrame !== null && (!(k in prevLocals) || prevPrim !== v);
      scalarVars.push({ name: k, value: v, prevValue: prevPrim, changed });
    }
  }

  const hasNonMathDS =
    arrays.length > 0 ||
    strings.length > 0 ||
    stacks.length > 0 ||
    queues.length > 0 ||
    linkedLists.length > 0 ||
    trees.length > 0;
  const hasMathHint = hints.some((h) => h.kind === 'math');
  const codeForMath = fullCode || rawSourceLine || '';
  const hasBitwiseOps = /(&\s*1|>>=|<<=|>>|<<|\^|\|)/.test(codeForMath);
  const hasDigitOps = /(%\s*10|\/\s*10|\/\/\s*10)/.test(codeForMath);

  if (sieveVisual || hasMathHint || questionType === 'math' || (!hasNonMathDS && scalarVars.length > 0)) {
    const formula = substituteFormula(rawSourceLine, prevLocals, locals);
    const modulo = detectModuloVisual(rawSourceLine, prevLocals, locals);

    if (mathHistory) {
      if (formula) mathHistory.push(frame.line, formula);
      else if (scalarVars.some((sv) => sv.changed)) {
        const changes = scalarVars
          .filter((sv) => sv.changed)
          .slice(0, 2)
          .map((sv) => `${sv.name}=${String(sv.value)}`)
          .join(', ');
        if (changes) mathHistory.push(frame.line, changes);
      }
    }

    let digits: MathDigitsVisual | null = null;
    if (hasDigitOps) {
      const targetVar =
        scalarVars.find((sv) => /^(x|n|num|temp|curr|orig|rev)$/i.test(sv.name) && typeof sv.value === 'number' && sv.value >= 0) ??
        scalarVars.find((sv) => typeof sv.value === 'number' && Number.isInteger(sv.value) && sv.value >= 0);
      if (targetVar && typeof targetVar.value === 'number') {
        digits = {
          name: targetVar.name,
          value: targetVar.value,
          digits: String(Math.trunc(targetVar.value)).split(''),
          highlightLast: Boolean(rawSourceLine && /%\s*10/.test(rawSourceLine)),
        };
      }
    }

    let bits: MathBitsVisual | null = null;
    if (hasBitwiseOps) {
      const bitVar =
        scalarVars.find((sv) => /^(exp|n|mask|num|x|k)$/i.test(sv.name) && typeof sv.value === 'number' && sv.value >= 0) ??
        scalarVars.find((sv) => typeof sv.value === 'number' && Number.isInteger(sv.value) && sv.value >= 0);
      if (bitVar && typeof bitVar.value === 'number') {
        const rawBin = Math.trunc(bitVar.value).toString(2);
        const padLen = rawBin.length <= 4 ? 4 : rawBin.length <= 8 ? 8 : 16;
        bits = {
          name: bitVar.name,
          value: bitVar.value,
          bits: rawBin.padStart(padLen, '0'),
        };
      }
    }

    const title = sieveVisual
      ? `Prime Sieve (${sieveVisual.name})`
      : modulo
        ? 'Modulo / Euclidean Arithmetic'
        : bits
          ? 'Bitwise / Fast Math'
          : digits
            ? 'Digit Manipulation'
            : 'Math Computation';

    math = {
      id: `math_${frame.line}`,
      title,
      variables: scalarVars,
      formula,
      modulo,
      digits,
      bits,
      sieve: sieveVisual,
      history: mathHistory ? mathHistory.snapshot() : [],
    };
  }

  const stepDescription =
    actionSummary[0] ?? (rawSourceLine ? `Executing: ${rawSourceLine}` : `Line ${frame.line}`);

  // When a specific QuestionType is selected, focus the scene on that mode
  if (questionType === 'array') {
    return { arrays, strings: [], stacks: [], queues: [], linkedLists: [], trees: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'string') {
    return { arrays: [], strings, stacks: [], queues: [], linkedLists: [], trees: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'linked-list') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists, trees: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'stack') {
    return { arrays: [], strings: [], stacks, queues: [], linkedLists: [], trees: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'queue') {
    return { arrays: [], strings: [], stacks: [], queues, linkedLists: [], trees: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'tree') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees, recursion, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'recursion') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees: [], recursion, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }
  if (questionType === 'math') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees: [], recursion: null, math, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine };
  }

  return {
    arrays,
    strings,
    stacks,
    queues,
    linkedLists,
    trees,
    recursion,
    math,
    actionSummary: actionSummary.slice(0, 4),
    stepDescription,
    sourceLine: rawSourceLine,
  };
}
