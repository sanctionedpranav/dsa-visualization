export {
  isTraceRef,
  type HeapEntry,
  type StackFrame,
  type SupportedLanguage,
  type TraceCapabilities,
  type TraceEvent,
  type TraceFrame,
  type TracePrimitive,
  type TraceRef,
  type TraceRequest,
  type TraceResult,
  type TraceValue,
} from '../../shared/contracts';
import type { TracePrimitive } from '../../shared/contracts';

export type QuestionType =
  | 'auto'
  | 'array'
  | 'string'
  | 'linked-list'
  | 'stack'
  | 'queue'
  | 'tree'
  | 'graph'
  | 'recursion'
  | 'math';

export interface VizHint {
  kind: 'array' | 'string' | 'linked-list' | 'stack' | 'queue' | 'tree' | 'graph' | 'map' | 'set' | 'grid' | 'heap' | 'math';
  varName: string;
}

export interface StringModel {
  id: string;
  name: string;
  chars: string[];
  pointers: ArrayPointer[];
  highlights: number[];
  comparePair: [number, number] | null;
  writtenIndex: number | null;
  windowRange: [number, number] | null;
  fullValue: string;
}

export interface ArrayPointer {
  name: string;
  index: number;
}

export interface ArrayModel {
  id: string;
  name: string;
  values: TracePrimitive[];
  itemIds: string[];
  pointers: ArrayPointer[];
  highlights: number[];
  comparedIndices: number[];
  comparePair: [number, number] | null;
  swappedIndices: [number, number] | null;
  writtenIndex: number | null;
  windowRange?: [number, number] | null;
}

export interface StackModel {
  id: string;
  name: string;
  items: TracePrimitive[];
  op: 'push' | 'pop' | null;
}

export interface QueueModel {
  id: string;
  name: string;
  items: TracePrimitive[];
  op: 'enqueue' | 'dequeue' | null;
}

export interface LinkedListNodeModel {
  id: string;
  value: string;
  nextId: string | null;
  prevId: string | null;
  pointers: string[];
  highlighted: boolean;
}

export interface LinkedListModel {
  id: string;
  name: string;
  nodes: LinkedListNodeModel[];
  hasCycle: boolean;
  variant?: 'singly' | 'doubly';
}

export interface TreeNodeDatum {
  id: string;
  value: string;
  children: TreeNodeDatum[];
  side?: 'left' | 'right' | 'child';
  pointers: string[];
  highlighted: boolean;
  visitState?: 'visiting' | 'queued' | 'visited';
  status?: 'active' | 'returned' | 'returning' | 'default';
  returnLabel?: string;
}

export interface ConditionCallout {
  expression: string;
  evaluated: string;
  result: boolean;
}

export type StepMarkerKind = 'swap' | 'write' | 'push' | 'pop' | 'return' | 'normal';

export interface TreeModel {
  id: string;
  name: string;
  kind?: 'data' | 'recursion';
  root: TreeNodeDatum | null;
  returningEdge?: { fromId: string; toId: string; label: string } | null;
}

export interface RecursionFrameModel {
  depth: number;
  fn: string;
  summary: string;
  isActive: boolean;
  isRecursive: boolean;
}

export interface RecursionModel {
  frames: RecursionFrameModel[];
  hasRecursion: boolean;
  hasMultiBranch: boolean;
  op: 'push' | 'pop' | null;
  phase: 'building' | 'falling';
  maxDepth: number;
  callTree: TreeModel | null;
}

export interface MathVariableModel {
  name: string;
  value: TracePrimitive;
  prevValue?: TracePrimitive;
  changed: boolean;
}

export interface MathModuloVisual {
  dividend: number;
  divisor: number;
  quotient: number;
  remainder: number;
}

export interface MathBitsVisual {
  name: string;
  value: number;
  bits: string;
}

export interface MathDigitsVisual {
  name: string;
  value: number;
  digits: string[];
  highlightLast: boolean;
}

export interface MathSieveVisual {
  name: string;
  items: Array<{ index: number; isPrime: boolean }>;
  activeIndex: number | null;
}

export interface MathModel {
  id: string;
  title: string;
  variables: MathVariableModel[];
  formula: string | null;
  modulo: MathModuloVisual | null;
  digits: MathDigitsVisual | null;
  bits: MathBitsVisual | null;
  sieve: MathSieveVisual | null;
  history: string[];
}

export interface HashMapEntryModel {
  key: string;
  value: string;
  isNew?: boolean;
  changed?: boolean;
}

export interface HashMapModel {
  id: string;
  name: string;
  typeName?: string;
  entries: HashMapEntryModel[];
}

export interface HashSetItemModel {
  value: string;
  isNew?: boolean;
}

export interface HashSetModel {
  id: string;
  name: string;
  typeName?: string;
  items: HashSetItemModel[];
}

export interface GridModel {
  id: string;
  name: string;
  rows: TracePrimitive[][];
  activeCell: [number, number] | null;
  changedCells: Array<[number, number]>;
  readCells: Array<[number, number]>;
}

export interface HeapModel {
  id: string;
  name: string;
  typeName?: string;
  items: TracePrimitive[];
  root: TreeNodeDatum | null;
  activeIndices: number[];
}

export interface GraphNodeModel {
  id: string;
  label: string;
  highlighted?: boolean;
  visited?: boolean;
}

export interface GraphEdgeModel {
  from: string;
  to: string;
  weight?: string;
}

export interface GraphModel {
  id: string;
  name: string;
  directed: boolean;
  weighted: boolean;
  nodes: GraphNodeModel[];
  edges: GraphEdgeModel[];
}

export interface DetectedScene {
  arrays: ArrayModel[];
  strings: StringModel[];
  stacks: StackModel[];
  queues: QueueModel[];
  linkedLists: LinkedListModel[];
  trees: TreeModel[];
  maps?: HashMapModel[];
  sets?: HashSetModel[];
  grids?: GridModel[];
  heaps?: HeapModel[];
  graphs?: GraphModel[];
  recursion: RecursionModel | null;
  math: MathModel | null;
  actionSummary: string[];
  stepDescription?: string;
  sourceLine?: string;
  conditionCallout?: ConditionCallout | null;
}
