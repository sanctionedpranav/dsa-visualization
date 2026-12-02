export type SupportedLanguage = 'javascript' | 'python' | 'c' | 'cpp' | 'java';

export type TraceRef = { ref: string };

export type TracePrimitive = number | string | boolean | null;

export type TraceValue = TracePrimitive | TraceRef | { kind: 'undefined' };

export type HeapEntry =
  | {
      kind: 'array';
      items: TraceValue[];
      typeName?: string;
    }
  | {
      kind: 'map';
      entries: Array<[string, TraceValue]>;
      typeName?: string;
    }
  | {
      kind: 'set';
      items: TraceValue[];
      typeName?: string;
    }
  | {
      kind: 'object';
      typeName: string;
      fields: Record<string, TraceValue>;
    };

export interface StackFrame {
  fn: string;
  locals: Record<string, TraceValue>;
}

export interface TraceEvent {
  kind: 'assign' | 'compare' | 'swap' | 'write' | 'allocate' | 'visit' | 'call' | 'return';
  detail?: string;
}

export interface TraceFrame {
  step: number;
  line: number;
  stdout: string;
  stack: StackFrame[];
  heap: Record<string, HeapEntry>;
  events?: TraceEvent[];
}

export interface TraceResult {
  language: SupportedLanguage;
  status: 'ok' | 'error';
  truncatedReason: 'MAX_STEPS' | 'TIMEOUT' | null;
  error?: string;
  frames: TraceFrame[];
}

export interface TraceRequest {
  language: SupportedLanguage;
  code: string;
  stdin?: string;
  maxSteps?: number;
}

export interface TraceCapabilities {
  service: string;
  version: string;
  languages: SupportedLanguage[];
  maxStepsLimit: number;
}

export function isTraceRef(val: TraceValue | undefined): val is TraceRef {
  return typeof val === 'object' && val !== null && 'ref' in val && typeof val.ref === 'string';
}

