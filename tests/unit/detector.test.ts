import { describe, expect, it } from '@jest/globals';
import { ArrayItemTracker, detectScene, detectSceneForFrames, parseVizHints } from '../../client/engine/detector';
import type { TraceFrame } from '../../client/types/trace';

describe('Unit: Scene Detector, Hint Parser, and Trackers', () => {
  it('parses // @viz and # @viz hints accurately', () => {
    const code = `
// @viz stack myBuf
# @viz queue tasks
// @viz array vals
// @viz string text
// @viz linked-list headNode
// @viz tree rootNode
# @viz math counter
`;
    expect(parseVizHints(code)).toEqual([
      { kind: 'stack', varName: 'myBuf' },
      { kind: 'queue', varName: 'tasks' },
      { kind: 'array', varName: 'vals' },
      { kind: 'string', varName: 'text' },
      { kind: 'linked-list', varName: 'headNode' },
      { kind: 'tree', varName: 'rootNode' },
      { kind: 'math', varName: 'counter' },
    ]);
  });

  it('ArrayItemTracker preserves itemIds across swaps and detects writes vs swaps', () => {
    const tracker = new ArrayItemTracker();
    const first = tracker.track('arr', [10, 20, 30]);
    expect(first.itemIds).toEqual(['arr_el_0', 'arr_el_1', 'arr_el_2']);
    expect(first.swappedIndices).toBeNull();
    expect(first.writtenIndex).toBeNull();

    const swap = tracker.track('arr', [20, 10, 30]);
    expect(swap.swappedIndices).toEqual([0, 1]);
    expect(swap.writtenIndex).toBeNull();
    expect(swap.itemIds).toEqual(['arr_el_1', 'arr_el_0', 'arr_el_2']);

    const write = tracker.track('arr', [20, 99, 30]);
    expect(write.swappedIndices).toBeNull();
    expect(write.writtenIndex).toBe(1);

    const resized = tracker.track('arr', [20, 99]);
    expect(resized.itemIds).toEqual(['arr_el_0', 'arr_el_1']);
  });

  it('returns empty scene when frame is undefined', () => {
    const scene = detectScene(undefined, null);
    expect(scene).toEqual({
      arrays: [],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      recursion: null,
      math: null,
      actionSummary: [],
    });
  });

  it('detects String character tiles, pointers, comparisons, and sliding window range', () => {
    const code = 'const s = "abcba";\nlet left = 0, right = 4;\nif (s[left] === s[right]) {}';
    const frame: TraceFrame = {
      step: 1,
      line: 3,
      stdout: '',
      stack: [{ fn: 'main', locals: { s: 'abcba', left: 0, right: 4 } }],
      heap: {},
    };
    const [scene] = detectSceneForFrames([frame], [], code);
    expect(scene.strings).toHaveLength(1);
    expect(scene.strings[0].chars).toEqual(['a', 'b', 'c', 'b', 'a']);
    expect(scene.strings[0].comparePair).toEqual([0, 4]);
    expect(scene.strings[0].windowRange).toEqual([0, 4]);
    expect(scene.strings[0].pointers).toEqual([
      { name: 'left', index: 0 },
      { name: 'right', index: 4 },
    ]);
  });

  it('discovers pointer variables and comparison pairs on source line', () => {
    const code = 'const arr = [4, 2, 7];\nlet i = 0, j = 1;\nif (arr[i] > arr[j]) {}';
    const frame: TraceFrame = {
      step: 1,
      line: 3,
      stdout: '',
      stack: [{ fn: 'main', locals: { arr: { ref: 'a1' }, i: 0, j: 1 } }],
      heap: { a1: { kind: 'array', items: [4, 2, 7] } },
    };
    const scenes = detectSceneForFrames([frame], [], code);
    expect(scenes[0].arrays).toHaveLength(1);
    expect(scenes[0].arrays[0].pointers).toEqual([
      { name: 'i', index: 0 },
      { name: 'j', index: 1 },
    ]);
    expect(scenes[0].arrays[0].comparePair).toEqual([0, 1]);
  });

  it('detects linked list cycle and excludes subsumed pointers', () => {
    const frame: TraceFrame = {
      step: 1,
      line: 1,
      stdout: '',
      stack: [
        {
          fn: 'main',
          locals: {
            head: { ref: 'n1' },
            curr: { ref: 'n2' },
          },
        },
      ],
      heap: {
        n1: { kind: 'object', typeName: 'ListNode', fields: { val: 1, next: { ref: 'n2' } } },
        n2: { kind: 'object', typeName: 'ListNode', fields: { val: 2, next: { ref: 'n1' } } },
      },
    };
    const scenes = detectSceneForFrames([frame]);
    expect(scenes[0].linkedLists).toHaveLength(1);
    expect(scenes[0].linkedLists[0].hasCycle).toBe(true);
    expect(scenes[0].linkedLists[0].nodes.map((n) => n.value)).toEqual(['1', '2']);
    expect(scenes[0].linkedLists[0].nodes[0].pointers).toContain('head');
    expect(scenes[0].linkedLists[0].nodes[1].pointers).toContain('curr');
  });

  it('builds N-ary tree and ignores duplicate child variable roots', () => {
    const frame: TraceFrame = {
      step: 1,
      line: 1,
      stdout: '',
      stack: [{ fn: 'main', locals: { root: { ref: 't1' }, childRef: { ref: 't2' } } }],
      heap: {
        t1: { kind: 'object', typeName: 'Node', fields: { val: 100, children: { ref: 'c1' } } },
        c1: { kind: 'array', items: [{ ref: 't2' }, { ref: 't3' }] },
        t2: { kind: 'object', typeName: 'Node', fields: { val: 200, children: { ref: 'empty' } } },
        t3: { kind: 'object', typeName: 'Node', fields: { val: 300, children: { ref: 'empty' } } },
        empty: { kind: 'array', items: [] },
      },
    };
    const [scene] = detectSceneForFrames([frame]);
    expect(scene.trees).toHaveLength(1);
    expect(scene.trees[0].root?.value).toBe('100');
    expect(scene.trees[0].root?.children.map((c) => c.value)).toEqual(['200', '300']);
    expect(scene.trees[0].root?.children[0].pointers).toContain('childRef');
  });

  it('tracks single-branch building and falling recursion phases while ignoring main', () => {
    const code = 'function rec(n) {\n  if (n <= 1) return 1;\n  return n * rec(n - 1);\n}';
    const frames: TraceFrame[] = [
      { step: 1, line: 1, stdout: '', stack: [{ fn: 'main', locals: {} }], heap: {} },
      { step: 2, line: 2, stdout: '', stack: [{ fn: 'main', locals: {} }, { fn: 'rec', locals: { n: 3 } }], heap: {} },
      { step: 3, line: 2, stdout: '', stack: [{ fn: 'main', locals: {} }, { fn: 'rec', locals: { n: 3 } }, { fn: 'rec', locals: { n: 2 } }], heap: {} },
      { step: 4, line: 2, stdout: '', stack: [{ fn: 'main', locals: {} }, { fn: 'rec', locals: { n: 3 } }, { fn: 'rec', locals: { n: 2 } }, { fn: 'rec', locals: { n: 1 } }], heap: {} },
      { step: 5, line: 3, stdout: '', stack: [{ fn: 'main', locals: {} }, { fn: 'rec', locals: { n: 3 } }, { fn: 'rec', locals: { n: 2 } }], heap: {} },
    ];
    const scenes = detectSceneForFrames(frames, [], code);
    expect(scenes[2].recursion?.phase).toBe('building');
    expect(scenes[2].recursion?.hasMultiBranch).toBe(false);
    expect(scenes[2].recursion?.callTree).toBeNull();
    expect(scenes[4].recursion?.phase).toBe('falling');
    expect(scenes[4].recursion?.maxDepth).toBe(4);
  });

  it('computes Math modulo, binary bits, digit breakdown, and substituted formula', () => {
    const code = [
      'let a = 25, b = 7, exp = 13, x = 492;',
      'const rem = a % b;',
      'const lsb = exp & 1;',
      'const last = x % 10;',
    ].join('\n');
    const frames: TraceFrame[] = [
      { step: 1, line: 1, stdout: '', stack: [{ fn: 'main', locals: { a: 25, b: 7, exp: 13, x: 492 } }], heap: {} },
      { step: 2, line: 2, stdout: '', stack: [{ fn: 'main', locals: { a: 25, b: 7, exp: 13, x: 492, rem: 4 } }], heap: {} },
      { step: 3, line: 3, stdout: '', stack: [{ fn: 'main', locals: { a: 25, b: 7, exp: 13, x: 492, rem: 4, lsb: 1 } }], heap: {} },
      { step: 4, line: 4, stdout: '', stack: [{ fn: 'main', locals: { a: 25, b: 7, exp: 13, x: 492, rem: 4, lsb: 1, last: 2 } }], heap: {} },
    ];
    const scenes = detectSceneForFrames(frames, [], code, 'math');
    expect(scenes[1].math?.modulo).toEqual({ dividend: 25, divisor: 7, quotient: 3, remainder: 4 });
    expect(scenes[1].math?.formula).toContain('25 % 7');
    expect(scenes[2].math?.bits?.bits).toBe('1101');
    expect(scenes[3].math?.digits?.digits).toEqual(['4', '9', '2']);
    expect(scenes[3].math?.digits?.highlightLast).toBe(true);
  });
});

