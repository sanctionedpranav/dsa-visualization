import {
  isTraceRef,
  type ArrayModel,
  type ConditionCallout,
  type DetectedScene,
  type GraphEdgeModel,
  type GraphModel,
  type GraphNodeModel,
  type GridModel,
  type HashMapEntryModel,
  type HashMapModel,
  type HashSetItemModel,
  type HashSetModel,
  type HeapEntry,
  type HeapModel,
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
const HEAP_NAME_RE = /^(pq|heap|min_?heap|max_?heap|priority_?queue)$/i;
const GRID_NAME_RE = /^(dp|grid|board|matrix|mat|memo|table|dist|cost|maze|dungeon|triangle|visited|vis)$/i;
const GRAPH_NAME_RE = /^(adj|adj_?list|adj_?mat|graph|edges)$/i;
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

function detectWindowRange(pointers: ArrayModel['pointers']): [number, number] | null {
  const ptrByLowName = new Map(pointers.map((p) => [p.name.toLowerCase(), p.index]));
  for (const [loName, hiName] of [
    ['left', 'right'],
    ['l', 'r'],
    ['start', 'end'],
    ['low', 'high'],
    ['lo', 'hi'],
    ['beg', 'end'],
    ['win_start', 'win_end'],
  ]) {
    const loIdx = ptrByLowName.get(loName);
    const hiIdx = ptrByLowName.get(hiName);
    if (loIdx !== undefined && hiIdx !== undefined && loIdx <= hiIdx) {
      return [loIdx, hiIdx];
    }
  }
  return null;
}

export function parseVizHints(code: string): VizHint[] {
  const hints: VizHint[] = [];
  const re = /(?:\/\/|#)\s*@viz\s+(array|string|linked-list|stack|queue|tree|graph|map|set|grid|heap|math)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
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
    if (
      !['next', 'prev', 'nextNode', 'prevNode', 'previous', 'back', 'nxt', 'left', 'right', 'children'].includes(k) &&
      isPrimitive(v)
    ) {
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

function formatShortValue(val: TraceValue | undefined, heap: Record<string, HeapEntry>): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'object') {
    if ('kind' in val && val.kind === 'undefined') return 'undefined';
    if ('ref' in val) {
      const entry = heap[val.ref];
      if (!entry) return val.ref;
      if (entry.kind === 'object') {
        return `${entry.typeName}(${extractNodeValue(entry.fields)})`;
      }
      if (entry.kind === 'array') {
        const preview = entry.items
          .slice(0, 6)
          .map((it) => (isPrimitive(it) ? String(it) : isTraceRef(it) ? formatShortValue(it, heap) : '•'))
          .join(', ');
        return `[${preview}${entry.items.length > 6 ? ', …' : ''}]`;
      }
      if (entry.kind === 'map') return `{…${entry.entries.length}}`;
      if (entry.kind === 'set') return `Set(${entry.items.length})`;
    }
    return '•';
  }
  if (typeof val === 'string' && /^0x[0-9a-f]{4,}$/i.test(val)) {
    const obj = heap[`p_${val}`] ?? heap[val];
    if (obj?.kind === 'object') return `${obj.typeName}(${extractNodeValue(obj.fields)})`;
  }
  return String(val);
}

function extract2DAccesses(
  sourceLine: string | undefined,
  varName: string,
  rows: TracePrimitive[][],
  locals: Record<string, TraceValue>
): Array<[number, number]> {
  if (!sourceLine) return [];
  const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*\\[\\s*([^\\]]+)\\s*\\]\\s*\\[\\s*([^\\]]+)\\s*\\]`, 'g');
  const cells: Array<[number, number]> = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(sourceLine)) !== null) {
    const r = evalSimpleIndexExpr(m[1], locals);
    const c = evalSimpleIndexExpr(m[2], locals);
    if (
      r !== null &&
      c !== null &&
      r >= 0 &&
      r < rows.length &&
      c >= 0 &&
      c < rows[r].length
    ) {
      const key = `${r},${c}`;
      if (!seen.has(key)) {
        seen.add(key);
        cells.push([r, c]);
      }
    }
  }
  return cells;
}

function buildHeapTree(
  items: TracePrimitive[],
  heapId: string,
  activeIndices: Set<number>
): TreeNodeDatum | null {
  if (items.length === 0) return null;
  const maxNodes = Math.min(items.length, 31);
  const buildNode = (idx: number, side?: 'left' | 'right'): TreeNodeDatum => {
    const children: TreeNodeDatum[] = [];
    const leftIdx = 2 * idx + 1;
    const rightIdx = 2 * idx + 2;
    if (leftIdx < maxNodes) children.push(buildNode(leftIdx, 'left'));
    if (rightIdx < maxNodes) children.push(buildNode(rightIdx, 'right'));
    const isActive = activeIndices.has(idx);
    return {
      id: `${heapId}_h${idx}`,
      value: String(items[idx]),
      children,
      side,
      pointers: idx === 0 ? ['top'] : [],
      highlighted: isActive,
      visitState: isActive ? 'visiting' : undefined,
    };
  };
  return buildNode(0);
}

function collectGraphNodeStates(
  locals: Record<string, TraceValue>,
  heap: Record<string, HeapEntry>
): { highlighted: Set<string>; visited: Set<string> } {
  const highlighted = new Set<string>();
  const visited = new Set<string>();

  for (const [name, val] of Object.entries(locals)) {
    if (
      /^(u|v|node|cur|curr|src|start|target|dst|next_?node)$/i.test(name) &&
      (typeof val === 'number' || typeof val === 'string')
    ) {
      highlighted.add(String(val));
    }
    if (!isTraceRef(val)) continue;
    const entry = heap[val.ref];
    if (!entry) continue;
    const lower = name.toLowerCase();
    const typeLow = (entry.typeName || '').toLowerCase();
    if (
      entry.kind === 'array' &&
      (QUEUE_NAME_RE.test(name) || STACK_NAME_RE.test(name) || typeLow.includes('queue') || typeLow.includes('deque'))
    ) {
      for (const item of entry.items) {
        if (isPrimitive(item) && item !== null) highlighted.add(String(item));
      }
    } else if (entry.kind === 'set' && /^(visited|vis|seen)$/i.test(lower)) {
      for (const item of entry.items) {
        if (isPrimitive(item) && item !== null) visited.add(String(item));
      }
    } else if (entry.kind === 'array' && /^(visited|vis|seen)$/i.test(lower)) {
      entry.items.forEach((it, idx) => {
        if (it === true || (typeof it === 'number' && it > 0)) {
          visited.add(String(idx));
        }
      });
    }
  }

  return { highlighted, visited };
}

function buildGraphModel(
  varName: string,
  refId: string,
  entry: HeapEntry,
  heap: Record<string, HeapEntry>,
  locals: Record<string, TraceValue>,
  claimedHeapIds: Set<string>
): GraphModel | null {
  if (entry.kind !== 'map' && entry.kind !== 'array') return null;

  const nodeOrder: string[] = [];
  const nodeSet = new Set<string>();
  const rawEdges: GraphEdgeModel[] = [];
  let weighted = false;
  const toClaim: string[] = [refId];

  const ensureNode = (id: string) => {
    if (!nodeSet.has(id)) {
      nodeSet.add(id);
      nodeOrder.push(id);
    }
  };

  if (entry.kind === 'map') {
    for (const [uKey, nbrVal] of entry.entries) {
      const u = String(uKey);
      ensureNode(u);
      if (isTraceRef(nbrVal)) {
        const nbrEntry = heap[nbrVal.ref];
        if (nbrEntry?.kind === 'array' || nbrEntry?.kind === 'set') {
          toClaim.push(nbrVal.ref);
          for (const item of nbrEntry.items) {
            if (isPrimitive(item) && item !== null) {
              const v = String(item);
              ensureNode(v);
              rawEdges.push({ from: u, to: v });
            } else if (isTraceRef(item)) {
              const sub = heap[item.ref];
              if (sub?.kind === 'array' && sub.items.length >= 2) {
                const v = formatShortValue(sub.items[0], heap);
                const w = formatShortValue(sub.items[1], heap);
                ensureNode(v);
                rawEdges.push({ from: u, to: v, weight: w });
                weighted = true;
              } else if (sub?.kind === 'object') {
                const targetVal = sub.fields.to ?? sub.fields.node ?? sub.fields.v ?? sub.fields.val;
                if (targetVal !== undefined) {
                  const v = formatShortValue(targetVal, heap);
                  const wVal = sub.fields.weight ?? sub.fields.w ?? sub.fields.cost ?? sub.fields.dist;
                  const weight = wVal !== undefined ? formatShortValue(wVal, heap) : undefined;
                  if (weight !== undefined) weighted = true;
                  ensureNode(v);
                  rawEdges.push({ from: u, to: v, ...(weight !== undefined ? { weight } : {}) });
                }
              }
            }
          }
        }
      } else if (isPrimitive(nbrVal) && nbrVal !== null && nbrVal !== false) {
        const v = String(nbrVal);
        ensureNode(v);
        rawEdges.push({ from: u, to: v });
      }
    }
  } else {
    // entry.kind === 'array'
    const rowRefs: Array<{ arr: Extract<HeapEntry, { kind: 'array' }>; id: string }> = [];
    for (const item of entry.items) {
      if (!isTraceRef(item)) return null;
      const sub = heap[item.ref];
      if (!sub || sub.kind !== 'array') return null;
      rowRefs.push({ arr: sub, id: item.ref });
      toClaim.push(item.ref);
    }
    if (rowRefs.length === 0) return null;

    const allPrimRows = rowRefs.map((r) => resolveCollectionItems(r.arr.items, heap, false));
    const isSquareMatrix =
      rowRefs.length >= 2 &&
      allPrimRows.every(
        (r) => r !== null && r.length === rowRefs.length && r.every((c) => typeof c === 'number')
      ) &&
      (/mat/i.test(varName) ||
        (rowRefs.length >= 3 &&
          allPrimRows.every((r) => r!.every((c) => c === 0 || c === 1 || c === -1))));

    const isEdgeList = /^edges$/i.test(varName);

    if (isSquareMatrix) {
      for (let r = 0; r < allPrimRows.length; r++) ensureNode(String(r));
      const allZeroOne = allPrimRows.every((r) => r!.every((c) => c === 0 || c === 1));
      for (let r = 0; r < allPrimRows.length; r++) {
        const row = allPrimRows[r]!;
        for (let c = 0; c < row.length; c++) {
          const val = Number(row[c]);
          if (val > 0 && !(r === c && val === 0)) {
            rawEdges.push({
              from: String(r),
              to: String(c),
              ...(allZeroOne ? {} : { weight: String(val) }),
            });
            if (!allZeroOne) weighted = true;
          }
        }
      }
    } else if (isEdgeList) {
      for (const row of allPrimRows) {
        if (!row || row.length < 2 || row.length > 3) return null;
        const u = String(row[0]);
        const v = String(row[1]);
        ensureNode(u);
        ensureNode(v);
        if (row.length === 3) {
          weighted = true;
          rawEdges.push({ from: u, to: v, weight: String(row[2]) });
        } else {
          rawEdges.push({ from: u, to: v });
        }
      }
    } else {
      for (let u = 0; u < rowRefs.length; u++) {
        const uStr = String(u);
        ensureNode(uStr);
        for (const nbr of rowRefs[u].arr.items) {
          if (isPrimitive(nbr) && nbr !== null) {
            const vStr = String(nbr);
            ensureNode(vStr);
            rawEdges.push({ from: uStr, to: vStr });
          } else if (isTraceRef(nbr)) {
            const sub = heap[nbr.ref];
            if (sub?.kind === 'array' && sub.items.length >= 2) {
              const vStr = formatShortValue(sub.items[0], heap);
              const wStr = formatShortValue(sub.items[1], heap);
              ensureNode(vStr);
              rawEdges.push({ from: uStr, to: vStr, weight: wStr });
              weighted = true;
            } else if (sub?.kind === 'object') {
              const targetVal = sub.fields.to ?? sub.fields.node ?? sub.fields.v ?? sub.fields.val;
              if (targetVal !== undefined) {
                const vStr = formatShortValue(targetVal, heap);
                const wVal = sub.fields.weight ?? sub.fields.w ?? sub.fields.cost ?? sub.fields.dist;
                const weight = wVal !== undefined ? formatShortValue(wVal, heap) : undefined;
                if (weight !== undefined) weighted = true;
                ensureNode(vStr);
                rawEdges.push({ from: uStr, to: vStr, ...(weight !== undefined ? { weight } : {}) });
              }
            }
          }
        }
      }
    }
  }

  if (nodeOrder.length === 0 || nodeOrder.length > 40) return null;

  // Detect symmetry: if every (u->v, w) also appears as (v->u, w), treat graph as undirected
  const edgeKey = (e: GraphEdgeModel) => `${e.from}→${e.to}:${e.weight ?? ''}`;
  const revKey = (e: GraphEdgeModel) => `${e.to}→${e.from}:${e.weight ?? ''}`;
  const edgeKeySet = new Set(rawEdges.map(edgeKey));
  const isSymmetric =
    rawEdges.length > 0 && rawEdges.every((e) => e.from === e.to || edgeKeySet.has(revKey(e)));

  const edges: GraphEdgeModel[] = [];
  const seenEdge = new Set<string>();
  for (const e of rawEdges) {
    const key = isSymmetric
      ? [e.from, e.to].sort().join('--') + `:${e.weight ?? ''}`
      : edgeKey(e);
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    edges.push(e);
  }

  const { highlighted, visited } = collectGraphNodeStates(locals, heap);
  const nodes: GraphNodeModel[] = nodeOrder.map((id) => ({
    id,
    label: id,
    highlighted: highlighted.has(id),
    visited: !highlighted.has(id) && visited.has(id),
  }));

  for (const id of toClaim) claimedHeapIds.add(id);

  return {
    id: refId,
    name: varName,
    directed: !isSymmetric,
    weighted,
    nodes,
    edges,
  };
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
  return (
    'next' in f ||
    'nextNode' in f ||
    'nxt' in f ||
    'prev' in f ||
    'prevNode' in f ||
    'previous' in f ||
    'back' in f
  );
}

function getListNextRef(fields: Record<string, TraceValue>): TraceValue | undefined {
  return fields.next ?? fields.nextNode ?? fields.nxt;
}

function getListPrevRef(fields: Record<string, TraceValue>): TraceValue | undefined {
  return fields.prev ?? fields.prevNode ?? fields.previous ?? fields.back;
}

function hasPrevLinkField(fields: Record<string, TraceValue>): boolean {
  return 'prev' in fields || 'prevNode' in fields || 'previous' in fields || 'back' in fields;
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

class TreeVisitTracker {
  private seenNodes = new Set<string>();

  computeStates(
    locals: Record<string, TraceValue>,
    heap: Record<string, HeapEntry>,
    stack: StackFrame[]
  ): { visiting: Set<string>; queued: Set<string>; visited: Set<string> } {
    const queued = new Set<string>();
    const visiting = new Set<string>();

    const topFn = stack.length > 0 ? stack[stack.length - 1].fn : '<module>';
    const inActiveTraversalFn = topFn !== '<module>' && topFn !== '<leetcode_driver>' && topFn !== 'main';
    const nonDriverUserFrames = stack.filter(
      (sf) => sf.fn !== '<module>' && sf.fn !== '<leetcode_driver>' && sf.fn !== 'main'
    );
    const activeLocals = nonDriverUserFrames.length > 0 ? nonDriverUserFrames[nonDriverUserFrames.length - 1].locals : locals;

    for (const [name, val] of Object.entries(locals)) {
      if (!isTraceRef(val)) continue;
      const entry = heap[val.ref];
      if (entry?.kind === 'array') {
        const typeLow = (entry.typeName || '').toLowerCase();
        const isContainer =
          STACK_NAME_RE.test(name) ||
          QUEUE_NAME_RE.test(name) ||
          typeLow.includes('queue') ||
          typeLow.includes('deque') ||
          typeLow.includes('stack');
        if (isContainer) {
          for (const item of entry.items) {
            if (isTraceRef(item) && isTreeNode(heap[item.ref])) {
              queued.add(item.ref);
            } else if (typeof item === 'string' && /^0x[0-9a-f]{4,}$/i.test(item)) {
              const id = heap[`p_${item}`] ? `p_${item}` : item;
              if (isTreeNode(heap[id])) queued.add(id);
            }
          }
        }
      }
    }

    for (const [name, val] of Object.entries(activeLocals)) {
      if (!isTraceRef(val) || !isTreeNode(heap[val.ref])) continue;
      if (/^__arg_\d+$/.test(name) || name === 'tree') continue;
      const isRootName = name === 'root';
      const hasQueueOrOtherTraversalPtr =
        queued.size > 0 ||
        Object.keys(activeLocals).some((k) => k !== 'root' && k !== 'tree' && isTraceRef(activeLocals[k]) && isTreeNode(heap[(activeLocals[k] as { ref: string }).ref]));
      // Only treat `root` as visiting when recursively traversing (no root-level queue) or non-root pointer (`node`, `curr`, `cur`)
      if (!isRootName || (inActiveTraversalFn && nonDriverUserFrames.length >= 2 && !hasQueueOrOtherTraversalPtr)) {
        visiting.add(val.ref);
      }
    }

    for (const id of queued) this.seenNodes.add(id);
    for (const id of visiting) this.seenNodes.add(id);

    const visited = new Set<string>();
    for (const id of this.seenNodes) {
      if (!visiting.has(id) && !queued.has(id)) {
        visited.add(id);
      }
    }
    return { visiting, queued, visited };
  }
}

function extractBranchConditionExpr(sourceLine: string | undefined): string | null {
  if (!sourceLine) return null;
  const line = sourceLine.trim();

  // for (init; cond; update)
  const forMatch = line.match(/^for\s*\(/);
  if (forMatch) {
    const startIdx = line.indexOf('(');
    let depth = 0;
    let closeIdx = -1;
    for (let i = startIdx; i < line.length; i++) {
      if (line[i] === '(') depth++;
      else if (line[i] === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx > startIdx) {
      const inner = line.slice(startIdx + 1, closeIdx);
      const parts = inner.split(';');
      if (parts.length === 3 && parts[1].trim()) {
        return parts[1].trim();
      }
    }
    return null;
  }

  // if (...) / else if (...) / while (...)
  const parenCond = line.match(/^(?:else\s+if|if|while)\s*\(/);
  if (parenCond) {
    const startIdx = line.indexOf('(', parenCond[0].length - 1);
    let depth = 0;
    for (let i = startIdx; i < line.length; i++) {
      if (line[i] === '(') depth++;
      else if (line[i] === ')') {
        depth--;
        if (depth === 0) {
          const expr = line.slice(startIdx + 1, i).trim();
          return expr || null;
        }
      }
    }
  }

  // Python `if cond:` / `elif cond:` / `while cond:`
  const pyCond = line.match(/^(?:elif|if|while)\s+(.+?):\s*(?:#.*)?$/);
  if (pyCond) {
    return pyCond[1].trim();
  }

  return null;
}

type EvalVal =
  | { kind: 'num'; val: number; display: string }
  | { kind: 'str'; val: string; display: string }
  | { kind: 'bool'; val: boolean; display: string }
  | { kind: 'null'; val: null; display: string }
  | { kind: 'ref'; val: string; display: string };

function getContainerItems(
  val: TraceValue | undefined,
  heap: Record<string, HeapEntry>
): TracePrimitive[] | string[] | null {
  if (typeof val === 'string') return val.split('');
  if (isTraceRef(val)) {
    const entry = heap[val.ref];
    if (entry?.kind === 'array') {
      return entry.items.map((x) => (isPrimitive(x) ? x : null)).filter((x): x is TracePrimitive => x !== undefined);
    }
  }
  return null;
}

function evalOperandValue(
  rawExpr: string,
  locals: Record<string, TraceValue>,
  heap: Record<string, HeapEntry>
): EvalVal | null {
  const expr = rawExpr.trim();
  if (!expr) return null;

  if (expr === 'true' || expr === 'True') return { kind: 'bool', val: true, display: 'true' };
  if (expr === 'false' || expr === 'False') return { kind: 'bool', val: false, display: 'false' };
  if (expr === 'null' || expr === 'nullptr' || expr === 'None') return { kind: 'null', val: null, display: 'null' };
  if (/^-?\d+(\.\d+)?$/.test(expr)) return { kind: 'num', val: Number(expr), display: expr };

  const charLit = expr.match(/^'(.)'$/);
  if (charLit) return { kind: 'str', val: charLit[1], display: `'${charLit[1]}'` };
  const strLit = expr.match(/^"([^"]*)"$/);
  if (strLit) return { kind: 'str', val: strLit[1], display: `"${strLit[1]}"` };

  // !expr or not expr
  if (/^(?:!|not\s+)/.test(expr)) {
    const innerRaw = expr.startsWith('!') ? expr.slice(1) : expr.slice(3);
    const inner = evalOperandValue(innerRaw, locals, heap);
    if (!inner) return null;
    const truthy =
      inner.kind === 'bool'
        ? inner.val
        : inner.kind === 'null'
          ? false
          : inner.kind === 'num'
            ? inner.val !== 0
            : inner.kind === 'str'
              ? inner.val.length > 0
              : true;
    return { kind: 'bool', val: !truthy, display: `!${inner.display}` };
  }

  // .empty() / .isEmpty()
  const emptyCall = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(?:empty|isEmpty)\s*\(\s*\)$/);
  if (emptyCall && emptyCall[1] in locals) {
    const items = getContainerItems(locals[emptyCall[1]], heap);
    if (items !== null) {
      const res = items.length === 0;
      return { kind: 'bool', val: res, display: `${emptyCall[1]}.empty() (${res})` };
    }
  }

  // .front() / .top() / .peek()
  const frontCall = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(front|top|peek)\s*\(\s*\)$/);
  if (frontCall && frontCall[1] in locals) {
    const entry = isTraceRef(locals[frontCall[1]]) ? heap[(locals[frontCall[1]] as { ref: string }).ref] : undefined;
    if (entry?.kind === 'array' && entry.items.length > 0) {
      const firstOrLast =
        frontCall[2] === 'top' && (entry.typeName || '').toLowerCase() === 'stack'
          ? entry.items[entry.items.length - 1]
          : entry.items[0];
      if (typeof firstOrLast === 'number') {
        return { kind: 'num', val: firstOrLast, display: `${frontCall[1]}.${frontCall[2]}() (${firstOrLast})` };
      }
      if (typeof firstOrLast === 'string') {
        return { kind: 'str', val: firstOrLast, display: `${frontCall[1]}.${frontCall[2]}() (${firstOrLast})` };
      }
    }
  }

  // .length / .length() / .size() / len(var)
  const lenCall =
    expr.match(/^len\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)$/) ??
    expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(?:length|size)(?:\s*\(\s*\))?$/);
  if (lenCall && lenCall[1] in locals) {
    const items = getContainerItems(locals[lenCall[1]], heap);
    if (items !== null) {
      return { kind: 'num', val: items.length, display: `${lenCall[1]}.size (${items.length})` };
    }
  }

  // arr[indexExpr]
  const idxMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(.+)\s*\]$/);
  if (idxMatch && idxMatch[1] in locals) {
    const idxEval = evalOperandValue(idxMatch[2], locals, heap);
    const items = getContainerItems(locals[idxMatch[1]], heap);
    if (idxEval?.kind === 'num' && Number.isInteger(idxEval.val) && items !== null) {
      const idx = idxEval.val;
      if (idx >= 0 && idx < items.length) {
        const el = items[idx];
        if (typeof el === 'number') {
          return { kind: 'num', val: el, display: `${idxMatch[1]}[${idx}] (${el})` };
        }
        if (typeof el === 'string') {
          return { kind: 'str', val: el, display: `${idxMatch[1]}[${idx}] ('${el}')` };
        }
        if (typeof el === 'boolean') {
          return { kind: 'bool', val: el, display: `${idxMatch[1]}[${idx}] (${el})` };
        }
      }
    }
  }

  // Plain variable in locals
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(expr) && expr in locals) {
    const v = locals[expr];
    if (v === null) return { kind: 'null', val: null, display: `${expr} (null)` };
    if (typeof v === 'number') return { kind: 'num', val: v, display: `${expr} (${v})` };
    if (typeof v === 'boolean') return { kind: 'bool', val: v, display: `${expr} (${v})` };
    if (typeof v === 'string') return { kind: 'str', val: v, display: `${expr} ("${v}")` };
    if (isTraceRef(v)) {
      const e = heap[v.ref];
      const lbl = e?.kind === 'object' ? extractNodeValue(e.fields) : v.ref;
      return { kind: 'ref', val: v.ref, display: `${expr} (${lbl})` };
    }
  }

  return null;
}

function splitTopLevelLogical(expr: string, op: '&&' | '||' | 'and' | 'or'): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSq = 0;
  let quote: string | null = null;
  let last = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote && expr[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === '[') inSq++;
    else if (ch === ']') inSq = Math.max(0, inSq - 1);
    if (depth === 0 && inSq === 0) {
      if ((op === '&&' || op === '||') && expr.slice(i, i + 2) === op) {
        parts.push(expr.slice(last, i).trim());
        last = i + 2;
        i++;
      } else if ((op === 'and' || op === 'or') && expr.slice(i).match(new RegExp(`^\\s+${op}\\s+`))) {
        const m = expr.slice(i).match(new RegExp(`^\\s+${op}\\s+`))!;
        parts.push(expr.slice(last, i).trim());
        last = i + m[0].length;
        i += m[0].length - 1;
      }
    }
  }
  parts.push(expr.slice(last).trim());
  return parts.filter(Boolean);
}

function evalAtomicClause(
  clause: string,
  locals: Record<string, TraceValue>,
  heap: Record<string, HeapEntry>
): { evaluated: string; result: boolean } | null {
  let depth = 0;
  let inSq = 0;
  let quote: string | null = null;
  const ops = ['===', '!==', '<=', '>=', '==', '!=', '<', '>'];
  for (let i = 0; i < clause.length; i++) {
    const ch = clause[i];
    if (quote) {
      if (ch === quote && clause[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === '[') inSq++;
    else if (ch === ']') inSq = Math.max(0, inSq - 1);
    if (depth === 0 && inSq === 0) {
      const op = ops.find((candidate) => clause.startsWith(candidate, i));
      if (op) {
        const lhs = evalOperandValue(clause.slice(0, i), locals, heap);
        const rhs = evalOperandValue(clause.slice(i + op.length), locals, heap);
        if (!lhs || !rhs) return null;
        let res: boolean | null = null;
        if (op === '<' && lhs.kind === 'num' && rhs.kind === 'num') res = lhs.val < rhs.val;
        else if (op === '<=' && lhs.kind === 'num' && rhs.kind === 'num') res = lhs.val <= rhs.val;
        else if (op === '>' && lhs.kind === 'num' && rhs.kind === 'num') res = lhs.val > rhs.val;
        else if (op === '>=' && lhs.kind === 'num' && rhs.kind === 'num') res = lhs.val >= rhs.val;
        else if (op === '==' || op === '===') res = lhs.val === rhs.val;
        else if (op === '!=' || op === '!==') res = lhs.val !== rhs.val;
        if (res === null) return null;
        return { evaluated: `${lhs.display} ${op} ${rhs.display}`, result: res };
      }
    }
  }

  const single = evalOperandValue(clause, locals, heap);
  if (single?.kind === 'bool') {
    return { evaluated: single.display, result: single.val };
  }
  return null;
}

function evaluateBranchCondition(
  sourceLine: string | undefined,
  locals: Record<string, TraceValue>,
  heap: Record<string, HeapEntry>
): ConditionCallout | null {
  const expr = extractBranchConditionExpr(sourceLine);
  if (!expr) return null;

  const orParts = expr.includes('||')
    ? splitTopLevelLogical(expr, '||')
    : /\bor\b/.test(expr)
      ? splitTopLevelLogical(expr, 'or')
      : [expr];

  if (orParts.length > 1) {
    const subs = orParts.map((p) => evalAtomicClause(p, locals, heap));
    if (subs.some((s) => s !== null)) {
      const valid = subs.filter((s): s is { evaluated: string; result: boolean } => s !== null);
      if (valid.length === subs.length) {
        return {
          expression: expr,
          evaluated: valid.map((v) => v.evaluated).join(' || '),
          result: valid.some((v) => v.result),
        };
      }
    }
    return null;
  }

  const andParts = expr.includes('&&')
    ? splitTopLevelLogical(expr, '&&')
    : /\band\b/.test(expr)
      ? splitTopLevelLogical(expr, 'and')
      : [expr];

  if (andParts.length > 1) {
    const subs = andParts.map((p) => evalAtomicClause(p, locals, heap));
    if (subs.every((s) => s !== null)) {
      const valid = subs as Array<{ evaluated: string; result: boolean }>;
      return {
        expression: expr,
        evaluated: valid.map((v) => v.evaluated).join(' && '),
        result: valid.every((v) => v.result),
      };
    }
    return null;
  }

  const atomic = evalAtomicClause(expr, locals, heap);
  if (!atomic) return null;
  return { expression: expr, evaluated: atomic.evaluated, result: atomic.result };
}

class ListCycleTracker {
  private states = new Map<
    string,
    {
      firstSeenHasCycle: boolean;
      revealed: boolean;
      hadSeparatePointers: boolean;
      movedPtrs: Set<string>;
      prevPtrIndexByName: Map<string, number>;
    }
  >();

  constructor(private readonly totalFrames: number) {}

  resolve(
    varName: string,
    nodes: LinkedListNodeModel[],
    rawHasCycle: boolean,
    rawSourceLine?: string
  ): boolean {
    if (!rawHasCycle) {
      const key = /^(?:head|listHead|l\d*|dummy)$/i.test(varName) ? '__primary_list__' : varName;
      const existing = this.states.get(key);
      if (existing) {
        existing.firstSeenHasCycle = false;
      } else {
        this.states.set(key, {
          firstSeenHasCycle: false,
          revealed: false,
          hadSeparatePointers: false,
          movedPtrs: new Set<string>(),
          prevPtrIndexByName: new Map<string, number>(),
        });
      }
      return false;
    }

    if (this.totalFrames <= 1) return true;

    const key = /^(?:head|listHead|l\d*|dummy)$/i.test(varName) ? '__primary_list__' : varName;
    let st = this.states.get(key);
    if (!st) {
      st = {
        firstSeenHasCycle: true,
        revealed: false,
        hadSeparatePointers: false,
        movedPtrs: new Set<string>(),
        prevPtrIndexByName: new Map<string, number>(),
      };
      this.states.set(key, st);
    }

    if (st.revealed) return true;

    // Newly wired cycle created during execution (was linear before -> cyclic now)
    if (!st.firstSeenHasCycle) {
      st.revealed = true;
      return true;
    }

    const curPtrIndices = new Map<string, number>();
    const movingPtrsByNode: number[] = nodes.map(() => 0);
    nodes.forEach((n, idx) => {
      for (const p of n.pointers) {
        if (/^__arg_\d+$/.test(p) || p === 'listHead' || p === 'result') continue;
        curPtrIndices.set(p, idx);
        const prevIdx = st!.prevPtrIndexByName.get(p);
        if (idx > 0) {
          st!.movedPtrs.add(p);
          st!.hadSeparatePointers = true;
        } else if (prevIdx !== undefined && prevIdx !== idx) {
          st!.movedPtrs.add(p);
        }
        // Jumping backward from a later node to an earlier node crosses the back-edge
        if (prevIdx !== undefined && prevIdx > idx && prevIdx >= nodes.length - 2) {
          st!.revealed = true;
        }
        if (st!.movedPtrs.has(p) || !/^(?:head|listHead|l\d*|dummy|tail)$/i.test(p)) {
          movingPtrsByNode[idx] += 1;
        }
      }
    });

    // Meeting point (e.g. slow === fast) after pointers separated
    if (st.hadSeparatePointers && movingPtrsByNode.some((count) => count >= 2)) {
      st.revealed = true;
    }

    // Explicit return true on cycle detection check
    if (rawSourceLine && /^\s*return\s+(?:true|True)\b/.test(rawSourceLine) && st.hadSeparatePointers) {
      st.revealed = true;
    }

    st.prevPtrIndexByName = curPtrIndices;
    return st.revealed;
  }
}

function hasVisualStructures(scene: DetectedScene): boolean {
  return (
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
    scene.math !== null ||
    scene.recursion !== null
  );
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
  const treeVisits = new TreeVisitTracker();
  const listCycles = new ListCycleTracker(frames.length);
  const scenes: DetectedScene[] = [];
  let lastVisualScene: DetectedScene | null = null;

  for (let i = 0; i < frames.length; i++) {
    let cur = detectScene(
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
      stringCursors,
      treeVisits,
      listCycles
    );

    if (hasVisualStructures(cur)) {
      lastVisualScene = cur;
    } else if (lastVisualScene !== null) {
      const onlyWrapperStack =
        frames[i].stack.length === 0 ||
        frames[i].stack.every((sf) => sf.fn === '<module>' || sf.fn === '<leetcode_driver>');
      if (onlyWrapperStack || i === frames.length - 1) {
        const heldRecursion = lastVisualScene.recursion?.callTree
          ? { ...lastVisualScene.recursion, frames: [], op: null }
          : null;
        cur = {
          ...lastVisualScene,
          recursion: heldRecursion,
          stepDescription: cur.stepDescription,
          sourceLine: cur.sourceLine,
          conditionCallout: cur.conditionCallout,
          actionSummary:
            cur.actionSummary.length > 0
              ? cur.actionSummary
              : ['Execution finished · holding final visual state'],
        };
      }
    }

    scenes.push(cur);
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
  stringCursors?: StringCursorTracker,
  treeVisits?: TreeVisitTracker,
  listCycles?: ListCycleTracker
): DetectedScene {
  if (!frame) {
    return {
      arrays: [],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      maps: [],
      sets: [],
      grids: [],
      heaps: [],
      graphs: [],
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

  const visitStates = treeVisits ? treeVisits.computeStates(locals, heap, frame.stack) : null;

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
      const visitState: TreeNodeDatum['visitState'] = visitStates?.visiting.has(id)
        ? 'visiting'
        : visitStates?.queued.has(id)
          ? 'queued'
          : visitStates?.visited.has(id)
            ? 'visited'
            : undefined;
      return {
        id,
        value: extractNodeValue(entry.fields),
        children,
        side,
        pointers: ptrs,
        highlighted: ptrs.some((p) => p !== varName),
        visitState,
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
      const nextVal: TraceValue | undefined = getListNextRef(entry.fields);
      cur = isTraceRef(nextVal) ? nextVal.ref : null;
    }
    listReach.set(nodeId, seen);
  }

  const renderedListNodes = new Set<string>();
  const orderedCandidates = [...listCandidates].sort((a, b) => {
    const score = (n: string) => {
      if (/^__arg_\d+$/.test(n)) return 4;
      if (/^(result|newHead|ans|merged|res)$/i.test(n)) return 0;
      if (/^(head|front|first|list|l\d*|dummy)$/i.test(n)) return 1;
      if (/^(tail|rear|last|prev|curr|cur)$/i.test(n)) return 3;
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

    // If starting from a tail-like node that only links backward via `prev`, walk back to the true head
    let startId = nodeId;
    const seenBack = new Set<string>([startId]);
    while (seenBack.size < 50) {
      const e = heap[startId];
      if (!isLinkedListNode(e)) break;
      const pv = getListPrevRef(e.fields);
      const prevRefId = isTraceRef(pv) ? pv.ref : null;
      if (!prevRefId || seenBack.has(prevRefId) || !isLinkedListNode(heap[prevRefId])) break;
      const prevEntry = heap[prevRefId] as ObjectHeapEntry;
      const backNext = getListNextRef(prevEntry.fields);
      if (!isTraceRef(backNext) || backNext.ref !== startId) break;
      seenBack.add(prevRefId);
      startId = prevRefId;
    }
    if (renderedListNodes.has(startId)) continue;

    const nodes: LinkedListNodeModel[] = [];
    const seen = new Set<string>();
    let cur: string | null = startId;
    let hasCycle = false;
    let hasPrevField = false;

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

      const nextVal: TraceValue | undefined = getListNextRef(entry.fields);
      const prevVal: TraceValue | undefined = getListPrevRef(entry.fields);
      const nextId: string | null = isTraceRef(nextVal) ? nextVal.ref : null;
      const prevId = isTraceRef(prevVal) ? prevVal.ref : null;
      if (hasPrevLinkField(entry.fields) || prevId !== null) {
        hasPrevField = true;
      }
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
      const effectiveHasCycle = listCycles
        ? listCycles.resolve(varName, nodes, hasCycle, rawSourceLine)
        : hasCycle;
      linkedLists.push({
        id: `list_${startId}`,
        name: varName,
        nodes,
        hasCycle: effectiveHasCycle,
        variant: hasPrevField ? 'doubly' : 'singly',
      });
    }
  }

  // 4. Detect Graphs (before Maps & 2D Grids so adj lists/maps are not duplicated)
  const graphs: GraphModel[] = [];
  for (const [varName, val] of Object.entries(locals)) {
    if (!isTraceRef(val)) continue;
    if (/^__arg_\d+$/.test(varName)) continue;
    if (claimedHeapIds.has(val.ref)) continue;
    const entry = heap[val.ref];
    if (!entry || (entry.kind !== 'map' && entry.kind !== 'array')) continue;
    const hint = hintByVar.get(varName);
    const wantsGraph =
      hint === 'graph' ||
      (questionType === 'graph' && hint !== 'array' && hint !== 'grid' && hint !== 'map') ||
      (hint === undefined && GRAPH_NAME_RE.test(varName));
    if (!wantsGraph) continue;

    const gModel = buildGraphModel(varName, val.ref, entry, heap, locals, claimedHeapIds);
    if (gModel) {
      graphs.push(gModel);
    }
  }

  // 4A. Detect Heaps, 2D Grids/DP Tables, Stacks, Queues, Sieve Grids, Arrays, and Strings
  const heaps: HeapModel[] = [];
  const grids: GridModel[] = [];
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

    const treatAsHeap =
      hint === 'heap' ||
      typeLow === 'priority_queue' ||
      typeLow.includes('priorityqueue') ||
      (questionType === 'auto' &&
        hint !== 'array' &&
        hint !== 'queue' &&
        hint !== 'stack' &&
        HEAP_NAME_RE.test(varName));

    const treatAsStack =
      !treatAsHeap &&
      (questionType === 'stack'
        ? hint !== 'array' && hint !== 'queue'
        : questionType === 'auto' &&
          (hint === 'stack' || typeLow === 'stack' || (hint !== 'array' && hint !== 'queue' && STACK_NAME_RE.test(varName))));

    const treatAsQueue =
      !treatAsHeap &&
      !treatAsStack &&
      (questionType === 'queue'
        ? hint !== 'array' && hint !== 'stack'
        : questionType === 'auto' &&
          (hint === 'queue' || typeLow === 'queue' || typeLow.includes('deque') || (hint !== 'array' && QUEUE_NAME_RE.test(varName))));

    if (treatAsHeap) {
      const heapValues = resolveCollectionItems(entry.items, heap, true);
      if (heapValues !== null) {
        seenArrayIds.add(val.ref);
        claimedHeapIds.add(val.ref);
        const prevVal = prevLocals[varName];
        const prevEntry = isTraceRef(prevVal) ? prevHeap[prevVal.ref] : undefined;
        const prevValues =
          prevEntry && prevEntry.kind === 'array'
            ? resolveCollectionItems(prevEntry.items, prevHeap, true)
            : null;
        const activeIndices: number[] = [];
        if (prevValues) {
          const maxL = Math.max(heapValues.length, prevValues.length);
          for (let i = 0; i < heapValues.length; i++) {
            if (i >= prevValues.length || heapValues[i] !== prevValues[i]) {
              activeIndices.push(i);
            }
          }
          if (heapValues.length > prevValues.length) {
            actionSummary.push(`Push ${heapValues[heapValues.length - 1]} to heap ${varName}`);
          } else if (heapValues.length < prevValues.length) {
            actionSummary.push(`Pop ${prevValues[0] ?? 'top'} from heap ${varName}`);
          } else if (activeIndices.length > 0 && maxL > 0) {
            actionSummary.push(`Heapify ${varName} (${heapValues[0]} at top)`);
          }
        } else if (heapValues.length > 0) {
          activeIndices.push(0);
        }
        const activeSet = new Set(activeIndices);
        heaps.push({
          id: val.ref,
          name: varName,
          typeName: entry.typeName,
          items: heapValues,
          root: buildHeapTree(heapValues, val.ref, activeSet),
          activeIndices,
        });
        continue;
      }
    }

    // Check for 2D Grid / DP Table before rejecting nested arrays
    if (
      !treatAsStack &&
      !treatAsQueue &&
      !treatAsHeap &&
      entry.items.length > 0 &&
      entry.items.length <= 24 &&
      entry.items.every((it) => isTraceRef(it) && heap[it.ref]?.kind === 'array')
    ) {
      const rowEntries = entry.items.map(
        (it) => heap[(it as { ref: string }).ref] as Extract<HeapEntry, { kind: 'array' }>
      );
      const rowsResolved = rowEntries.map((r) => resolveCollectionItems(r.items, heap, false));
      const allValidRows = rowsResolved.every(
        (r): r is TracePrimitive[] => r !== null && r.length > 0 && r.length <= 24
      );
      if (allValidRows) {
        const rows = rowsResolved as TracePrimitive[][];
        const isRectangular =
          rows.length >= 2 && rows[0].length >= 2 && rows.every((r) => r.length === rows[0].length);
        const wantsGrid =
          hint === 'grid' ||
          (hint !== 'array' && (GRID_NAME_RE.test(varName) || isRectangular));
        if (wantsGrid) {
          seenArrayIds.add(val.ref);
          claimedHeapIds.add(val.ref);
          const prevVal = prevLocals[varName];
          const prevEntry = isTraceRef(prevVal) ? prevHeap[prevVal.ref] : undefined;
          const changedCells: Array<[number, number]> = [];
          if (prevEntry && prevEntry.kind === 'array') {
            for (let r = 0; r < rows.length; r++) {
              const prevRowRef = prevEntry.items[r];
              const prevRowEntry = isTraceRef(prevRowRef) ? prevHeap[prevRowRef.ref] : undefined;
              const prevRowVals =
                prevRowEntry && prevRowEntry.kind === 'array'
                  ? resolveCollectionItems(prevRowEntry.items, prevHeap, false)
                  : null;
              for (let c = 0; c < rows[r].length; c++) {
                if (!prevRowVals || c >= prevRowVals.length || prevRowVals[c] !== rows[r][c]) {
                  changedCells.push([r, c]);
                }
              }
            }
          }
          const readCells = extract2DAccesses(rawSourceLine, varName, rows, locals);
          const activeCell: [number, number] | null =
            changedCells.length > 0
              ? changedCells[changedCells.length - 1]
              : readCells.length > 0
                ? readCells[0]
                : null;
          if (changedCells.length === 1) {
            const [cr, cc] = changedCells[0];
            actionSummary.push(`Update ${varName}[${cr}][${cc}] = ${rows[cr][cc]}`);
          }
          grids.push({
            id: val.ref,
            name: varName,
            rows,
            activeCell,
            changedCells,
            readCells,
          });
          continue;
        }
      }
    }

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

    const windowRange = detectWindowRange(pointers);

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
      windowRange,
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
    const windowRange = detectWindowRange(pointers);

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

  // 4C. Detect HashMaps & HashSets (unclaimed by Graphs)
  const maps: HashMapModel[] = [];
  const sets: HashSetModel[] = [];
  const seenMapSetIds = new Set<string>();

  for (const [varName, val] of Object.entries(locals)) {
    if (!isTraceRef(val)) continue;
    if (/^__arg_\d+$/.test(varName)) continue;
    if (claimedHeapIds.has(val.ref) || seenMapSetIds.has(val.ref)) continue;
    const entry = heap[val.ref];
    if (!entry) continue;

    if (entry.kind === 'map') {
      seenMapSetIds.add(val.ref);
      const prevVal = prevLocals[varName];
      const prevEntry = isTraceRef(prevVal) ? prevHeap[prevVal.ref] : undefined;
      const prevMap = new Map<string, string>();
      if (prevEntry?.kind === 'map') {
        for (const [pk, pv] of prevEntry.entries) {
          prevMap.set(String(pk), formatShortValue(pv, prevHeap));
        }
      }
      const entries: HashMapEntryModel[] = entry.entries.map(([k, v]) => {
        const keyStr = String(k);
        const valueStr = formatShortValue(v, heap);
        const isNew = prevEntry?.kind === 'map' && !prevMap.has(keyStr);
        const changed = prevEntry?.kind === 'map' && prevMap.has(keyStr) && prevMap.get(keyStr) !== valueStr;
        if (isNew) {
          actionSummary.push(`Insert ${varName}[${keyStr}] = ${valueStr}`);
        } else if (changed) {
          actionSummary.push(`Update ${varName}[${keyStr}] = ${valueStr}`);
        }
        return { key: keyStr, value: valueStr, isNew, changed };
      });
      maps.push({
        id: val.ref,
        name: varName,
        typeName: entry.typeName,
        entries,
      });
    } else if (entry.kind === 'set') {
      seenMapSetIds.add(val.ref);
      const prevVal = prevLocals[varName];
      const prevEntry = isTraceRef(prevVal) ? prevHeap[prevVal.ref] : undefined;
      const prevSet = new Set<string>();
      if (prevEntry?.kind === 'set') {
        for (const pi of prevEntry.items) {
          prevSet.add(formatShortValue(pi, prevHeap));
        }
      }
      const items: HashSetItemModel[] = entry.items.map((item) => {
        const valueStr = formatShortValue(item, heap);
        const isNew = prevEntry?.kind === 'set' && !prevSet.has(valueStr);
        if (isNew) {
          actionSummary.push(`Add ${valueStr} to ${varName}`);
        }
        return { value: valueStr, isNew };
      });
      sets.push({
        id: val.ref,
        name: varName,
        typeName: entry.typeName,
        items,
      });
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

  const hasMathHint = hints.some((h) => h.kind === 'math');
  const codeForMath = fullCode || rawSourceLine || '';
  const hasBitwiseOps = /(&\s*1|>>=|<<=|>>|<<|\^|\|)/.test(codeForMath);
  const hasDigitOps = /(%\s*10|\/\s*10|\/\/\s*10)/.test(codeForMath);
  const hasNonMathDS =
    arrays.length > 0 ||
    strings.length > 0 ||
    stacks.length > 0 ||
    queues.length > 0 ||
    linkedLists.length > 0 ||
    trees.length > 0 ||
    grids.length > 0 ||
    heaps.length > 0 ||
    graphs.length > 0 ||
    (!hasDigitOps && !hasBitwiseOps && (maps.length > 0 || sets.length > 0));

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

  const conditionCallout = evaluateBranchCondition(rawSourceLine, locals, heap);

  const stepDescription =
    actionSummary[0] ?? (rawSourceLine ? `Executing: ${rawSourceLine}` : `Line ${frame.line}`);

  // When a specific QuestionType is selected, focus the scene on that mode
  if (questionType === 'array') {
    return { arrays, strings: [], stacks: [], queues: [], linkedLists: [], trees: [], maps: [], sets: [], grids, heaps: [], graphs: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'string') {
    return { arrays: [], strings, stacks: [], queues: [], linkedLists: [], trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'linked-list') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists, trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'stack') {
    return { arrays: [], strings: [], stacks, queues: [], linkedLists: [], trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'queue') {
    return { arrays: [], strings: [], stacks: [], queues, linkedLists: [], trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'tree') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees, maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'graph') {
    return { arrays: [], strings: [], stacks: [], queues, linkedLists: [], trees: [], maps: [], sets, grids: [], heaps: [], graphs, recursion: null, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'recursion') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion, math: null, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }
  if (questionType === 'math') {
    return { arrays: [], strings: [], stacks: [], queues: [], linkedLists: [], trees: [], maps: [], sets: [], grids: [], heaps: [], graphs: [], recursion: null, math, actionSummary: actionSummary.slice(0, 4), stepDescription, sourceLine: rawSourceLine, conditionCallout };
  }

  return {
    arrays,
    strings,
    stacks,
    queues,
    linkedLists,
    trees,
    maps,
    sets,
    grids,
    heaps,
    graphs,
    recursion,
    math,
    actionSummary: actionSummary.slice(0, 4),
    stepDescription,
    sourceLine: rawSourceLine,
    conditionCallout,
  };
}
