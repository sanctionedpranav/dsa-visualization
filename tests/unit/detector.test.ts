import { describe, expect, it } from '@jest/globals';
import { ArrayItemTracker, detectScene, detectSceneForFrames, parseVizHints } from '../../client/engine/detector';
import { detectLikelyLanguage, parseLeetCodeParams } from '../../client/engine/leetcodeParams';
import { normalizeTestCaseLines } from '../../shared/stdinNormalize';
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
      maps: [],
      sets: [],
      grids: [],
      heaps: [],
      graphs: [],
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

  it('evaluates branch condition callouts and links BFS Queue/Tree node visit states', () => {
    const code = [
      'while (writer < reader) {',
      '  if (height[writer] < height[reader]) writer++;',
      '}',
    ].join('\n');
    const condFrames: TraceFrame[] = [
      {
        step: 1,
        line: 1,
        stdout: '',
        stack: [{ fn: 'maxArea', locals: { writer: 0, reader: 3, height: { ref: 'h' } } }],
        heap: { h: { kind: 'array', items: [1, 8, 6, 7] } },
      },
      {
        step: 2,
        line: 2,
        stdout: '',
        stack: [{ fn: 'maxArea', locals: { writer: 2, reader: 1, height: { ref: 'h' } } }],
        heap: { h: { kind: 'array', items: [1, 8, 6, 7] } },
      },
    ];
    const condScenes = detectSceneForFrames(condFrames, [], code);
    expect(condScenes[0].conditionCallout).toEqual({
      expression: 'writer < reader',
      evaluated: 'writer (0) < reader (3)',
      result: true,
    });
    expect(condScenes[1].conditionCallout).toEqual({
      expression: 'height[writer] < height[reader]',
      evaluated: 'height[2] (6) < height[1] (8)',
      result: true,
    });

    const bfsHeap: TraceFrame['heap'] = {
      n3: { kind: 'object', typeName: 'TreeNode', fields: { val: 3, left: { ref: 'n9' }, right: { ref: 'n20' } } },
      n9: { kind: 'object', typeName: 'TreeNode', fields: { val: 9, left: null, right: null } },
      n20: { kind: 'object', typeName: 'TreeNode', fields: { val: 20, left: null, right: null } },
      q0: { kind: 'array', typeName: 'queue', items: [{ ref: 'n3' }] },
      q1: { kind: 'array', typeName: 'queue', items: [{ ref: 'n20' }] },
    };
    const bfsFrames: TraceFrame[] = [
      { step: 0, line: 1, stdout: '', stack: [{ fn: 'bfs', locals: { tree: { ref: 'n3' }, q: { ref: 'q0' } } }], heap: bfsHeap },
      { step: 1, line: 2, stdout: '', stack: [{ fn: 'bfs', locals: { tree: { ref: 'n3' }, q: { ref: 'q1' }, node: { ref: 'n9' } } }], heap: bfsHeap },
    ];
    const bfsScenes = detectSceneForFrames(bfsFrames);
    const root0 = bfsScenes[0].trees[0].root!;
    expect(root0.visitState).toBe('queued');
    const root1 = bfsScenes[1].trees[0].root!;
    expect(root1.visitState).toBe('visited');
    expect(root1.children[0].visitState).toBe('visiting');
    expect(root1.children[1].visitState).toBe('queued');
  });

  it('extracts auto-labeled LeetCode parameter specs across C++, Python, Java, and JS', () => {
    const cppParams = parseLeetCodeParams(
      `class Solution {
      public:
        int computeIt(int a, int b) { return a + b; }
        int evalRPN(vector<string>& tokens) { return computeIt(1, 2); }
      };`,
      'cpp'
    );
    expect(cppParams).toEqual([
      { name: 'tokens', typeLabel: 'vector<string>', defaultValue: '["2","1","+","3","*"]' },
    ]);

    const pyParams = parseLeetCodeParams(
      `class Solution:
    def dailyTemperatures(self, temperatures: List[int]) -> List[int]:
        return []`,
      'python'
    );
    expect(pyParams).toEqual([
      { name: 'temperatures', typeLabel: 'List[int]', defaultValue: '[73,74,75,71,69,72,76,73]' },
    ]);

    const javaParams = parseLeetCodeParams(
      `class Solution {
    public boolean backspaceCompare(String s, String t) {
        return true;
    }
}`,
      'java'
    );
    expect(javaParams.map((p) => p.name)).toEqual(['s', 't']);
    expect(javaParams[0].defaultValue).toBe('ab#c');
    expect(javaParams[1].defaultValue).toBe('ad#c');

    const jsParams = parseLeetCodeParams(
      `var twoSum = function(nums, target) { return [0, 1]; };`,
      'javascript'
    );
    expect(jsParams.map((p) => p.name)).toEqual(['nums', 'target']);
    expect(jsParams[1].defaultValue).toBe('9');
  });

  it('detects HashMap diffs, HashSet insertions, 2D Grids, PriorityQueues, and Graphs', () => {
    const code = 'dp[i][j] = dp[i - 1][j] + 1;';
    const frames: TraceFrame[] = [
      {
        step: 0,
        line: 1,
        stdout: '',
        stack: [
          {
            fn: 'solve',
            locals: {
              i: 1,
              j: 1,
              seen: { ref: 'mp0' },
              vis: { ref: 'st0' },
              dp: { ref: 'g0' },
              pq: { ref: 'h0' },
              adj: { ref: 'gr0' },
            },
          },
        ],
        heap: {
          mp0: { kind: 'map', entries: [['2', 0]], typeName: 'unordered_map' },
          st0: { kind: 'set', items: [1], typeName: 'unordered_set' },
          g0: { kind: 'array', items: [{ ref: 'r0' }, { ref: 'r1' }] },
          r0: { kind: 'array', items: [1, 1] },
          r1: { kind: 'array', items: [1, 0] },
          h0: { kind: 'array', items: [5, 3, 1], typeName: 'priority_queue' },
          gr0: { kind: 'array', items: [{ ref: 'n0' }, { ref: 'n1' }, { ref: 'n2' }] },
          n0: { kind: 'array', items: [1, 2] },
          n1: { kind: 'array', items: [2] },
          n2: { kind: 'array', items: [] },
        },
      },
      {
        step: 1,
        line: 1,
        stdout: '',
        stack: [
          {
            fn: 'solve',
            locals: {
              i: 1,
              j: 1,
              seen: { ref: 'mp1' },
              vis: { ref: 'st1' },
              dp: { ref: 'g1' },
              pq: { ref: 'h1' },
              adj: { ref: 'gr0' },
            },
          },
        ],
        heap: {
          mp1: { kind: 'map', entries: [['2', 9], ['7', 1]], typeName: 'unordered_map' },
          st1: { kind: 'set', items: [1, 4], typeName: 'unordered_set' },
          g1: { kind: 'array', items: [{ ref: 'r0b' }, { ref: 'r1b' }] },
          r0b: { kind: 'array', items: [1, 1] },
          r1b: { kind: 'array', items: [1, 2] },
          h1: { kind: 'array', items: [8, 5, 1, 3], typeName: 'priority_queue' },
          gr0: { kind: 'array', items: [{ ref: 'n0' }, { ref: 'n1' }, { ref: 'n2' }] },
          n0: { kind: 'array', items: [1, 2] },
          n1: { kind: 'array', items: [2] },
          n2: { kind: 'array', items: [] },
        },
      },
    ];

    const scenes = detectSceneForFrames(frames, [], code);
    const s1 = scenes[1];

    expect(s1.maps).toHaveLength(1);
    expect(s1.maps![0].entries).toEqual([
      { key: '2', value: '9', isNew: false, changed: true },
      { key: '7', value: '1', isNew: true, changed: false },
    ]);

    expect(s1.sets).toHaveLength(1);
    expect(s1.sets![0].items).toEqual([
      { value: '1', isNew: false },
      { value: '4', isNew: true },
    ]);

    expect(s1.grids).toHaveLength(1);
    expect(s1.grids![0].activeCell).toEqual([1, 1]);
    expect(s1.grids![0].changedCells).toEqual([[1, 1]]);

    expect(s1.heaps).toHaveLength(1);
    expect(s1.queues).toHaveLength(0);
    expect(s1.heaps![0].root?.value).toBe('8');
    expect(s1.heaps![0].root?.children.map((c) => c.value)).toEqual(['5', '1']);

    expect(s1.graphs).toHaveLength(1);
    expect(s1.graphs![0].directed).toBe(true);
    expect(s1.graphs![0].nodes.map((n) => n.id)).toEqual(['0', '1', '2']);
    expect(s1.graphs![0].edges).toEqual([
      { from: '0', to: '1' },
      { from: '0', to: '2' },
      { from: '1', to: '2' },
    ]);
  });

  it('detects windowRange on both ArrayModel and StringModel when paired window pointers exist', () => {
    const frame: TraceFrame = {
      step: 1,
      line: 1,
      stdout: '',
      stack: [
        {
          fn: 'windowStep',
          locals: {
            nums: { ref: 'a0' },
            s: 'abcdef',
            left: 1,
            right: 4,
          },
        },
      ],
      heap: {
        a0: { kind: 'array', items: [2, 4, 6, 8, 10] },
      },
    };
    const scenes = detectSceneForFrames(
      [frame],
      [],
      'if (s[left] === s[right] && nums[left] < nums[right]) {}'
    );
    expect(scenes[0].arrays[0].windowRange).toEqual([1, 4]);
    expect(scenes[0].strings[0].windowRange).toEqual([1, 4]);
  });

  it('detectLikelyLanguage identifies Java, C++, and Python code to catch dropdown mismatches', () => {
    const javaPartition = `class Solution {
    public ListNode partition(ListNode head, int x) {
        ListNode left = new ListNode(0);
        while (head != null) head = head.next;
        return left.next;
    }
}`;
    expect(detectLikelyLanguage(javaPartition)).toBe('java');
    expect(detectLikelyLanguage('#include <vector>\nListNode* f(ListNode* h) { return nullptr; }')).toBe('cpp');
    expect(detectLikelyLanguage('class Solution:\n    def reverseList(self, head):\n        return None')).toBe('python');
  });

  it('retains last active visual structures on final wrapper return step instead of blanking the canvas', () => {
    const frames: TraceFrame[] = [
      {
        step: 1,
        line: 3,
        stdout: '',
        stack: [{ fn: 'solve', locals: { nums: { ref: 'a0' }, i: 2 } }],
        heap: { a0: { kind: 'array', items: [10, 20, 30, 40] } },
      },
      {
        step: 2,
        line: 8,
        stdout: '40\n',
        stack: [{ fn: '<module>', locals: {} }],
        heap: {},
      },
    ];
    const scenes = detectSceneForFrames(frames, [], 'function solve(nums) {}\nsolve([10, 20, 30, 40]);');
    expect(scenes[1].arrays).toHaveLength(1);
    expect(scenes[1].arrays[0].values).toEqual([10, 20, 30, 40]);
  });

  it('distinguishes Singly vs Doubly Linked Lists and rewinds from tail-only pointers', () => {
    const singlyFrame: TraceFrame = {
      step: 1,
      line: 1,
      stdout: '',
      stack: [{ fn: 'main', locals: { head: { ref: 's1' } } }],
      heap: {
        s1: { kind: 'object', typeName: 'ListNode', fields: { val: 1, next: { ref: 's2' } } },
        s2: { kind: 'object', typeName: 'ListNode', fields: { val: 2, next: null } },
      },
    };
    const singlyScene = detectScene(singlyFrame, null);
    expect(singlyScene.linkedLists[0].variant).toBe('singly');

    const doublyTailOnlyFrame: TraceFrame = {
      step: 2,
      line: 2,
      stdout: '',
      stack: [{ fn: 'main', locals: { tail: { ref: 'd3' } } }],
      heap: {
        d1: { kind: 'object', typeName: 'DNode', fields: { val: 10, prev: null, next: { ref: 'd2' } } },
        d2: { kind: 'object', typeName: 'DNode', fields: { val: 20, prev: { ref: 'd1' }, next: { ref: 'd3' } } },
        d3: { kind: 'object', typeName: 'DNode', fields: { val: 30, prev: { ref: 'd2' }, next: null } },
      },
    };
    const doublyScene = detectScene(doublyTailOnlyFrame, null);
    expect(doublyScene.linkedLists[0].variant).toBe('doubly');
    expect(doublyScene.linkedLists[0].nodes.map((n) => n.value)).toEqual(['10', '20', '30']);
    expect(doublyScene.linkedLists[0].nodes.map((n) => n.prevId)).toEqual([null, 'd1', 'd2']);
  });

  it('normalizes both raw multi-line test cases and copy-pasted LeetCode Input lines', () => {
    expect(normalizeTestCaseLines('[3,2,0,-4]\n1')).toEqual(['[3,2,0,-4]', '1']);
    expect(normalizeTestCaseLines('Input: head = [3,2,0,-4], pos = 1')).toEqual(['[3,2,0,-4]', '1']);
    expect(normalizeTestCaseLines('nums = [2,7,11,15], target = 9')).toEqual(['[2,7,11,15]', '9']);
  });

  it('defers cycle highlight on pre-wired inputs until detected, while showing newly created cycles immediately', () => {
    const cycHeap = {
      n0: { kind: 'object' as const, typeName: 'ListNode', fields: { val: 3, next: { ref: 'n1' } } },
      n1: { kind: 'object' as const, typeName: 'ListNode', fields: { val: 2, next: { ref: 'n2' } } },
      n2: { kind: 'object' as const, typeName: 'ListNode', fields: { val: 0, next: { ref: 'n3' } } },
      n3: { kind: 'object' as const, typeName: 'ListNode', fields: { val: -4, next: { ref: 'n1' } } },
    };
    const preWiredFrames: TraceFrame[] = [
      { step: 0, line: 1, stdout: '', stack: [{ fn: '<leetcode_driver>', locals: { listHead: { ref: 'n0' } } }], heap: cycHeap },
      { step: 1, line: 2, stdout: '', stack: [{ fn: 'hasCycle', locals: { head: { ref: 'n0' }, slow: { ref: 'n0' }, fast: { ref: 'n0' } } }], heap: cycHeap },
      { step: 2, line: 4, stdout: '', stack: [{ fn: 'hasCycle', locals: { head: { ref: 'n0' }, slow: { ref: 'n1' }, fast: { ref: 'n2' } } }], heap: cycHeap },
      { step: 3, line: 5, stdout: '', stack: [{ fn: 'hasCycle', locals: { head: { ref: 'n0' }, slow: { ref: 'n2' }, fast: { ref: 'n1' } } }], heap: cycHeap },
    ];
    const preScenes = detectSceneForFrames(preWiredFrames);
    expect(preScenes[0].linkedLists[0].hasCycle).toBe(false);
    expect(preScenes[1].linkedLists[0].hasCycle).toBe(false);
    expect(preScenes[2].linkedLists[0].hasCycle).toBe(false);
    expect(preScenes[3].linkedLists[0].hasCycle).toBe(true);

    // Explicitly created cycle in code -> false before wiring, true when wired
    const wireFrames: TraceFrame[] = [
      {
        step: 0,
        line: 1,
        stdout: '',
        stack: [{ fn: 'main', locals: { head: { ref: 'a0' } } }],
        heap: {
          a0: { kind: 'object', typeName: 'ListNode', fields: { val: 1, next: { ref: 'a1' } } },
          a1: { kind: 'object', typeName: 'ListNode', fields: { val: 2, next: null } },
        },
      },
      {
        step: 1,
        line: 2,
        stdout: '',
        stack: [{ fn: 'main', locals: { head: { ref: 'a0' } } }],
        heap: {
          a0: { kind: 'object', typeName: 'ListNode', fields: { val: 1, next: { ref: 'a1' } } },
          a1: { kind: 'object', typeName: 'ListNode', fields: { val: 2, next: { ref: 'a0' } } },
        },
      },
    ];
    const wireScenes = detectSceneForFrames(wireFrames);
    expect(wireScenes[0].linkedLists[0].hasCycle).toBe(false);
    expect(wireScenes[1].linkedLists[0].hasCycle).toBe(true);
  });
});

