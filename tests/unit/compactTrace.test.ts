import { describe, expect, it } from '@jest/globals';
import { compactTraceFrames } from '../../client/engine/compactTrace';
import type { TraceFrame } from '../../client/types/trace';

function makeFrame(
  step: number,
  line: number,
  locals: Record<string, number | string> = {},
  fn = 'main',
  stdout = ''
): TraceFrame {
  return {
    step,
    line,
    stdout,
    stack: [{ fn, locals }],
    heap: {},
  };
}

describe('Unit: compactTraceFrames', () => {
  it('returns input unchanged when frames length <= 2', () => {
    expect(compactTraceFrames([], 'key')).toEqual([]);
    const one = [makeFrame(1, 1, { x: 1 })];
    expect(compactTraceFrames(one, 'key')).toEqual(one);
    const two = [makeFrame(1, 1, { x: 1 }), makeFrame(2, 2, { x: 2 })];
    expect(compactTraceFrames(two, 'milestones')).toEqual(two);
  });

  it('always preserves the first and last frame in key and milestones modes', () => {
    const frames = [
      makeFrame(1, 1, { i: 0 }),
      makeFrame(2, 2, { i: 0 }),
      makeFrame(3, 2, { i: 1 }),
      makeFrame(4, 3, { i: 1 }),
      makeFrame(5, 4, { i: 2 }),
    ];
    const keyOut = compactTraceFrames(frames, 'key');
    expect(keyOut[0]).toBe(frames[0]);
    expect(keyOut[keyOut.length - 1]).toBe(frames[frames.length - 1]);

    const msOut = compactTraceFrames(frames, 'milestones');
    expect(msOut[0]).toBe(frames[0]);
    expect(msOut[msOut.length - 1]).toBe(frames[frames.length - 1]);
  });

  it('drops duplicate identical frames on the same line in all mode', () => {
    const frames = [
      makeFrame(1, 1, { x: 1 }),
      makeFrame(2, 2, { x: 1 }),
      makeFrame(3, 2, { x: 1 }), // exact duplicate state + line
      makeFrame(4, 3, { x: 2 }),
    ];
    const res = compactTraceFrames(frames, 'all');
    expect(res.map((f) => f.step)).toEqual([1, 2, 4]);
  });

  it('keeps comparison and return lines when line changes even without state change in key mode', () => {
    const code = [
      'let x = 5;',
      'if (x < 10) {',
      '  x = x + 1;',
      '}',
      'return x;',
    ].join('\n');

    const frames = [
      makeFrame(1, 1, { x: 5 }),
      makeFrame(2, 2, { x: 5 }, 'fn'), // comparison line (fn shape differs from next or state differs)
      makeFrame(3, 3, { x: 6 }, 'fn'),
      makeFrame(4, 5, { x: 7 }, 'main'),
    ];
    const res = compactTraceFrames(frames, 'key', code);
    expect(res.map((f) => f.line)).toEqual([1, 2, 3, 5]);
  });

  it('skips consecutive identical-state frames via lookahead in key mode', () => {
    const code = 'let a = 1;\nfor (let i = 0; i < 3; i++) {\n  a++;\n}';
    const frames = [
      makeFrame(1, 1, { a: 1, i: 0 }),
      makeFrame(2, 2, { a: 1, i: 0 }), // skipped because step 3 has identical state+shape
      makeFrame(3, 3, { a: 1, i: 0 }),
      makeFrame(4, 3, { a: 2, i: 0 }),
      makeFrame(5, 4, { a: 2, i: 1 }),
    ];
    const res = compactTraceFrames(frames, 'key', code);
    expect(res.map((f) => f.step)).toEqual([1, 4, 5]);
  });

  it('milestones mode collapses pure local counter ticks but keeps stack push/pop and heap/stdout changes', () => {
    const frames: TraceFrame[] = [
      makeFrame(1, 1, { i: 0 }),
      makeFrame(2, 2, { i: 1 }),
      makeFrame(3, 3, { i: 2 }),
      {
        step: 4,
        line: 4,
        stdout: '',
        stack: [
          { fn: 'main', locals: { i: 2 } },
          { fn: 'helper', locals: { n: 2 } },
        ],
        heap: {},
      },
      {
        step: 5,
        line: 5,
        stdout: 'done',
        stack: [{ fn: 'main', locals: { i: 2 } }],
        heap: {},
      },
    ];
    const ms = compactTraceFrames(frames, 'milestones');
    expect(ms.map((f) => f.step)).toEqual([1, 4, 5]);
  });
});
