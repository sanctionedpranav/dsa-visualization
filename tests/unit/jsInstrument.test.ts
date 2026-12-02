import { describe, expect, it } from '@jest/globals';
import { executeInstrumentedJS } from '../../client/engine/jsInstrument';

describe('Unit: JavaScript AST Instrumentor & Executor', () => {
  it('returns error status with message on syntax error', () => {
    const res = executeInstrumentedJS('function broken( {');
    expect(res.status).toBe('error');
    expect(res.frames).toEqual([]);
    expect(res.error).toBeTruthy();
  });

  it('captures error message on uncaught runtime exception while preserving pre-crash frames', () => {
    const res = executeInstrumentedJS('const a = null;\nconsole.log(a.x);');
    expect(res.error).toContain('TypeError');
    expect(res.frames.length).toBeGreaterThan(0);

    const immediateThrow = executeInstrumentedJS('throw new Error("boom");');
    expect(immediateThrow.error).toContain('boom');
  });

  it('stops infinite loops deterministically at maxSteps with MAX_STEPS reason', () => {
    const res = executeInstrumentedJS('let c = 0;\nwhile (true) { c++; }', '', 35);
    expect(res.status).toBe('ok');
    expect(res.truncatedReason).toBe('MAX_STEPS');
    expect(res.frames).toHaveLength(35);
  });

  it('serializes arrays, objects, Map, Set, circular references, and special numbers safely', () => {
    const code = `
const arr = [1, 2, 3];
const m = new Map([["a", 10]]);
const s = new Set([7, 8]);
const n1 = { val: 1, next: null };
const n2 = { val: 2, next: n1 };
n1.next = n2;
const inf = Infinity;
console.log(arr.length, m.get("a"), s.has(7), inf);
`;
    const res = executeInstrumentedJS(code);
    expect(res.status).toBe('ok');
    const last = res.frames[res.frames.length - 1];
    expect(last.stdout).toContain('3 10 true Infinity');
    const heapKinds = new Set(Object.values(last.heap).map((h) => h.kind));
    expect(heapKinds.has('array')).toBe(true);
    expect(heapKinds.has('map')).toBe(true);
    expect(heapKinds.has('set')).toBe(true);
    expect(heapKinds.has('object')).toBe(true);
  });

  it('captures LeetCode TreeNode and ListNode snippets automatically', () => {
    const treeCode = `
function maxDepth(root) {
  if (!root) return 0;
  return 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
}
`;
    const treeRes = executeInstrumentedJS(treeCode, '[3,9,20,null,null,15,7]');
    expect(treeRes.status).toBe('ok');
    expect(treeRes.frames[treeRes.frames.length - 1].stdout).toContain('3');

    const listCode = `
function sumList(head) {
  let s = 0;
  while (head) { s += head.val; head = head.next; }
  return s;
}
`;
    const listRes = executeInstrumentedJS(listCode, '[5,10,15]');
    expect(listRes.status).toBe('ok');
    expect(listRes.frames[listRes.frames.length - 1].stdout).toContain('30');
  });

  it('shares heap references across stack frames during recursion', () => {
    const code = `
function step(arr, i) {
  if (i >= arr.length) return;
  arr[i] = arr[i] * 2;
  step(arr, i + 1);
}
const nums = [1, 2];
step(nums, 0);
`;
    const res = executeInstrumentedJS(code);
    expect(res.status).toBe('ok');
    const deep = res.frames.find((f) => f.stack.length >= 2);
    expect(deep).toBeDefined();
    expect(deep!.stack[0].locals.nums).toEqual(deep!.stack[1].locals.arr);
  });
});
