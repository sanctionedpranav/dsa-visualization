import { describe, expect, it } from 'vitest';
import { compactTraceFrames } from '../client/engine/compactTrace';
import { executeInstrumentedJS } from '../client/engine/jsInstrument';
import { detectSceneForFrames, parseVizHints } from '../client/engine/detector';
import { PRESETS } from './fixtures';
import { runCCppTrace } from '../server/runners/cCppRunner';
import { runJavaTrace } from '../server/runners/javaRunner';
import { runPythonTraceServer } from '../server/runners/pythonRunner';

describe('JavaScript AST Tracer & Auto-Detector (Array, Linked List, Stack, Queue, Recursion)', () => {
  it('traces Bubble Sort and detects writes, swaps, comparisons, and pointers', () => {
    const preset = PRESETS.find((p) => p.id === 'js-bubble-sort')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    expect(res.frames.length).toBeGreaterThan(20);
    expect(res.frames[res.frames.length - 1].stdout).toContain('11, 12, 22, 25, 34, 64, 90');

    const scenes = detectSceneForFrames(res.frames, [], preset.code);
    expect(scenes.some((s) => s.arrays.some((a) => a.writtenIndex !== null))).toBe(true);
    expect(scenes.some((s) => s.arrays.some((a) => a.comparePair !== null))).toBe(true);
    expect(
      scenes.some((s) => s.arrays.some((a) => a.pointers.some((p) => p.name === 'i' || p.name === 'j')))
    ).toBe(true);

    const swapRes = executeInstrumentedJS('const a = [5, 2, 9];\n[a[0], a[1]] = [a[1], a[0]];');
    const swapScenes = detectSceneForFrames(swapRes.frames);
    expect(
      swapScenes.some((s) => s.arrays.some((a) => a.swappedIndices?.[0] === 0 && a.swappedIndices?.[1] === 1))
    ).toBe(true);
  });

  it('stops infinite loops via MAX_STEPS', () => {
    const res = executeInstrumentedJS('let x = 0;\nwhile (true) { x++; }', '', 50);
    expect(res.status).toBe('ok');
    expect(res.truncatedReason).toBe('MAX_STEPS');
    expect(res.frames.length).toBe(50);
  });

  it('detects Linked List reversal and pointers', () => {
    const preset = PRESETS.find((p) => p.id === 'js-reverse-list')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames);
    expect(scenes.some((s) => s.linkedLists.length > 0)).toBe(true);
    expect(scenes[scenes.length - 1].linkedLists[0].nodes.map((n) => n.value)).toEqual([
      '40',
      '30',
      '20',
      '10',
    ]);
  });

  it('detects Stack push and pop operations', () => {
    const preset = PRESETS.find((p) => p.id === 'js-valid-parens')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Valid: true');
    const scenes = detectSceneForFrames(res.frames, parseVizHints(preset.code), preset.code);
    expect(scenes.some((s) => s.stacks.some((st) => st.op === 'push'))).toBe(true);
    expect(scenes.some((s) => s.stacks.some((st) => st.op === 'pop'))).toBe(true);
  });

  it('detects Queue enqueue and dequeue operations', () => {
    const preset = PRESETS.find((p) => p.id === 'js-queue-sim')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Served: 50');
    const scenes = detectSceneForFrames(res.frames, parseVizHints(preset.code), preset.code);
    expect(scenes.some((s) => s.queues.some((q) => q.op === 'enqueue'))).toBe(true);
    expect(scenes.some((s) => s.queues.some((q) => q.op === 'dequeue'))).toBe(true);
  });

  it('detects single-branch Recursion as Stack without callTree', () => {
    const preset = PRESETS.find((p) => p.id === 'js-factorial-rec')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('5! = 120');
    const scenes = detectSceneForFrames(res.frames, [], preset.code);
    expect(
      scenes.some(
        (s) =>
          s.recursion !== null &&
          s.recursion.hasRecursion &&
          !s.recursion.hasMultiBranch &&
          s.recursion.callTree === null &&
          s.recursion.frames.length >= 4 &&
          s.recursion.phase === 'building'
      )
    ).toBe(true);
    expect(scenes.some((s) => s.recursion?.phase === 'falling')).toBe(true);
  });

  it('detects Binary Tree DFS and multi-branch recursion Tree', () => {
    const preset = PRESETS.find((p) => p.id === 'js-bst-dfs')!;
    const res = executeInstrumentedJS(preset.code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames, [], preset.code);
    expect(scenes.some((s) => s.trees.length === 1 && s.trees[0].root?.value === '50')).toBe(true);
    expect(scenes.some((s) => s.recursion?.hasMultiBranch && s.recursion.callTree !== null)).toBe(true);
  });

  it('detects Math GCD modulo bar and Sieve of Eratosthenes grid', () => {
    const gcdPreset = PRESETS.find((p) => p.id === 'js-math-gcd')!;
    const gcdRes = executeInstrumentedJS(gcdPreset.code);
    expect(gcdRes.status).toBe('ok');
    expect(gcdRes.frames[gcdRes.frames.length - 1].stdout).toContain('GCD = 6');
    const gcdScenes = detectSceneForFrames(gcdRes.frames, [], gcdPreset.code);
    expect(gcdScenes.some((s) => s.math?.modulo?.dividend === 48 && s.math?.modulo?.remainder === 12)).toBe(true);
    expect(gcdScenes.some((s) => Boolean(s.math?.formula))).toBe(true);

    const sievePreset = PRESETS.find((p) => p.id === 'js-math-sieve')!;
    const sieveRes = executeInstrumentedJS(sievePreset.code);
    expect(sieveRes.status).toBe('ok');
    const sieveScenes = detectSceneForFrames(sieveRes.frames, [], sievePreset.code);
    const lastSieve = sieveScenes[sieveScenes.length - 1].math?.sieve;
    expect(lastSieve).toBeTruthy();
    expect(lastSieve!.items.filter((x) => x.isPrime).map((x) => x.index)).toEqual([
      2, 3, 5, 7, 11, 13, 17, 19,
    ]);
  });

  it('respects explicit QuestionType selection (stack, queue, array, math)', () => {
    const code = 'const box = [10, 20];\nbox.push(30);\nbox.pop();';
    const res = executeInstrumentedJS(code);
    expect(res.status).toBe('ok');

    const asStack = detectSceneForFrames(res.frames, [], code, 'stack');
    expect(asStack.some((s) => s.stacks.length === 1 && s.stacks[0].op === 'push')).toBe(true);
    expect(asStack.every((s) => s.arrays.length === 0)).toBe(true);

    const asQueue = detectSceneForFrames(res.frames, [], code, 'queue');
    expect(asQueue.some((s) => s.queues.length === 1 && s.queues[0].op === 'enqueue')).toBe(true);

    const asArray = detectSceneForFrames(res.frames, [], code, 'array');
    expect(asArray.some((s) => s.arrays.length === 1 && s.stacks.length === 0)).toBe(true);

    const asMath = detectSceneForFrames(res.frames, [], 'let x = 5; x = x * 2;', 'math');
    expect(asMath.some((s) => s.math !== null)).toBe(true);
  });

  it('compacts raw traces in key and milestones modes', () => {
    const fib = 'function fib(n) {\n  if (n <= 1) return n;\n  const a = fib(n - 1);\n  const b = fib(n - 2);\n  return a + b;\n}\nfib(6);';
    const res = executeInstrumentedJS(fib);
    const keyFrames = compactTraceFrames(res.frames, 'key', fib);
    const milestoneFrames = compactTraceFrames(res.frames, 'milestones', fib);
    expect(keyFrames.length).toBeLessThan(res.frames.length);
    expect(milestoneFrames.length).toBeLessThanOrEqual(keyFrames.length);

    const sortPreset = PRESETS.find((p) => p.id === 'js-bubble-sort')!;
    const sortRes = executeInstrumentedJS(sortPreset.code);
    const sortKey = compactTraceFrames(sortRes.frames, 'key', sortPreset.code);
    const sortMilestones = compactTraceFrames(sortRes.frames, 'milestones', sortPreset.code);
    expect(sortKey.length).toBeLessThan(sortRes.frames.length);
    expect(sortMilestones.length).toBeLessThan(sortKey.length);
  });
});

describe('Python, C, C++, and Java Backend Runners', () => {
  it('traces Python insertion sort, stack, and fibonacci recursion', async () => {
    const sortPreset = PRESETS.find((p) => p.id === 'py-insertion-sort')!;
    const res = await runPythonTraceServer(sortPreset.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('[10, 13, 14, 25, 29, 37]');

    const stackPreset = PRESETS.find((p) => p.id === 'py-stack-eval')!;
    const stRes = await runPythonTraceServer(stackPreset.code);
    expect(stRes.status).toBe('ok');
    const stScenes = detectSceneForFrames(stRes.frames);
    expect(stScenes.some((s) => s.stacks.length > 0)).toBe(true);

    const recPreset = PRESETS.find((p) => p.id === 'py-rec-fib')!;
    const recRes = await runPythonTraceServer(recPreset.code);
    expect(recRes.status).toBe('ok');
    expect(recRes.frames[recRes.frames.length - 1].stdout).toContain('fib(4) = 3');
    const recScenes = detectSceneForFrames(recRes.frames);
    expect(recScenes.some((s) => s.recursion?.hasRecursion && s.recursion.hasMultiBranch && s.recursion.callTree !== null)).toBe(true);

    const palPreset = PRESETS.find((p) => p.id === 'py-math-palindrome')!;
    const palRes = await runPythonTraceServer(palPreset.code);
    expect(palRes.status).toBe('ok');
    expect(palRes.frames[palRes.frames.length - 1].stdout).toContain('Palindrome: True');
    const palScenes = detectSceneForFrames(palRes.frames, [], palPreset.code);
    expect(palScenes.some((s) => s.math?.digits?.digits.join('') === '12321')).toBe(true);
  });

  it('traces C++ Selection Sort, Linked List, and Stack & Queue', async () => {
    const cppSort = PRESETS.find((p) => p.id === 'cpp-selection-sort')!;
    const res = await runCCppTrace('cpp', cppSort.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('10 20 30 40 50 70');
    const decScenes = detectSceneForFrames(res.frames, [], cppSort.code);
    const inHelper = decScenes.filter((_, idx) => res.frames[idx].stack.some((sf) => sf.fn === 'selectionSort'));
    expect(inHelper.every((sc) => sc.arrays.length === 1 && sc.arrays[0].values.length === 6)).toBe(true);
    expect(inHelper.some((sc) => sc.arrays[0].comparePair !== null)).toBe(true);

    const cppList = PRESETS.find((p) => p.id === 'cpp-linked-list')!;
    const listRes = await runCCppTrace('cpp', cppList.code);
    expect(listRes.status).toBe('ok');
    expect(detectSceneForFrames(listRes.frames).some((s) => s.linkedLists.length > 0)).toBe(true);

    const cppSq = PRESETS.find((p) => p.id === 'cpp-stack-queue')!;
    const sqRes = await runCCppTrace('cpp', cppSq.code);
    expect(sqRes.status).toBe('ok');
    const sqScenes = detectSceneForFrames(sqRes.frames);
    expect(sqScenes.some((s) => s.stacks.length > 0 && s.queues.length > 0)).toBe(true);

    const cppTree = PRESETS.find((p) => p.id === 'cpp-leetcode-maxdepth')!;
    const treeRes = await runCCppTrace('cpp', cppTree.code);
    expect(treeRes.status).toBe('ok');
    expect(treeRes.frames[treeRes.frames.length - 1].stdout).toContain('Output: 3');
    const treeScenes = detectSceneForFrames(treeRes.frames, [], cppTree.code);
    expect(treeScenes.some((s) => s.trees.length === 1 && s.trees[0].root?.value === '3')).toBe(true);
    expect(
      treeScenes.some(
        (s) =>
          s.recursion?.hasMultiBranch &&
          s.recursion.callTree?.root?.value === '3' &&
          s.recursion.callTree.returningEdge?.label === 'return 0'
      )
    ).toBe(true);

    const powPreset = PRESETS.find((p) => p.id === 'cpp-math-fastpow')!;
    const powRes = await runCCppTrace('cpp', powPreset.code);
    expect(powRes.status).toBe('ok');
    expect(powRes.frames[powRes.frames.length - 1].stdout).toContain('Result: 1594323');
    const powScenes = detectSceneForFrames(powRes.frames, [], powPreset.code);
    expect(powScenes.some((s) => s.math?.bits?.bits.endsWith('1101'))).toBe(true);
  }, 55000);

  it('traces C Bubble Sort and malloc linked list', async () => {
    const cSort = PRESETS.find((p) => p.id === 'c-bubble-sort')!;
    const res = await runCCppTrace('c', cSort.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('7 12 19 29 38 45');

    const cMalloc = `#include <stdio.h>
#include <stdlib.h>
typedef struct Node { int val; struct Node* next; } Node;
int main() {
    Node* a = malloc(sizeof(Node));
    Node* b = malloc(sizeof(Node));
    a->val = 10; a->next = b;
    b->val = 20; b->next = NULL;
    printf("%d -> %d\\n", a->val, a->next->val);
    return 0;
}`;
    const mRes = await runCCppTrace('c', cMalloc);
    expect(mRes.status).toBe('ok');
    expect(mRes.frames[mRes.frames.length - 1].stdout).toContain('10 -> 20');
    expect(detectSceneForFrames(mRes.frames).some((s) => s.linkedLists.length > 0)).toBe(true);
  }, 25000);

  it('traces Java Binary Search and LeetCode reverseList', async () => {
    const jSearch = PRESETS.find((p) => p.id === 'java-binary-search')!;
    const res = await runJavaTrace(jSearch.code);
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Found at index 4');

    const jList = PRESETS.find((p) => p.id === 'java-leetcode-list')!;
    const listRes = await runJavaTrace(jList.code);
    expect(listRes.status).toBe('ok');
    const listScenes = detectSceneForFrames(listRes.frames, [], jList.code);
    expect(listScenes.some((s) => s.linkedLists.length > 0)).toBe(true);
  }, 25000);
});
