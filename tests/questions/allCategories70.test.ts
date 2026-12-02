import { describe, expect, it } from '@jest/globals';
import { compactTraceFrames } from '../../client/engine/compactTrace';
import { detectSceneForFrames, parseVizHints } from '../../client/engine/detector';
import { traceAnyLanguage } from '../helpers/traceHelper';
import { QUESTIONS_70, type QuestionCategory } from './questionsCatalog';

const CATEGORIES: QuestionCategory[] = [
  'array',
  'string',
  'linked-list',
  'stack',
  'queue',
  'tree',
  'recursion',
  'math',
];

describe('80+ DSA Questions Matrix (10 Questions x 8 Categories across 5 Languages)', () => {
  it('contains at least 80 questions and at least 10 in each category', () => {
    expect(QUESTIONS_70.length).toBeGreaterThanOrEqual(80);
    for (const cat of CATEGORIES) {
      const count = QUESTIONS_70.filter((q) => q.category === cat).length;
      expect(count).toBeGreaterThanOrEqual(10);
    }
    const langs = new Set(QUESTIONS_70.map((q) => q.language));
    expect(langs).toEqual(new Set(['javascript', 'python', 'c', 'cpp', 'java']));
  });

  for (const cat of CATEGORIES) {
    const items = QUESTIONS_70.filter((q) => q.category === cat);

    describe(`Category: ${cat} (${items.length} questions)`, () => {
      it.each(items)(
        '$id: $title ($language)',
        async (q) => {
          const res = await traceAnyLanguage(q.language, q.code, q.stdin ?? '', 1200);
          expect(res.error ?? undefined).toBeUndefined();
          expect(res.status).toBe('ok');
          expect(res.frames.length).toBeGreaterThan(0);

          if (q.expectedStdoutIncludes) {
            const finalStdout = res.frames[res.frames.length - 1].stdout;
            expect(finalStdout).toContain(q.expectedStdoutIncludes);
          }

          const compact = compactTraceFrames(res.frames, 'key', q.code);
          expect(compact.length).toBeGreaterThan(0);
          expect(compact.length).toBeLessThanOrEqual(res.frames.length);

          const hints = parseVizHints(q.code);
          const scenes = detectSceneForFrames(
            compact,
            hints,
            q.code,
            q.questionType ?? 'auto'
          );
          expect(scenes.length).toBe(compact.length);

          if (q.expectVisuals.arrays) {
            expect(scenes.some((s) => s.arrays.length > 0)).toBe(true);
          }
          if (q.expectVisuals.strings) {
            expect(scenes.some((s) => s.strings.length > 0)).toBe(true);
          }
          if (q.expectVisuals.linkedLists) {
            expect(scenes.some((s) => s.linkedLists.length > 0)).toBe(true);
          }
          if (q.expectVisuals.stacks) {
            expect(scenes.some((s) => s.stacks.length > 0)).toBe(true);
          }
          if (q.expectVisuals.queues) {
            expect(scenes.some((s) => s.queues.length > 0)).toBe(true);
          }
          if (q.expectVisuals.trees) {
            expect(scenes.some((s) => s.trees.length > 0)).toBe(true);
          }
          if (q.expectVisuals.recursion) {
            expect(scenes.some((s) => s.recursion !== null && s.recursion.hasRecursion)).toBe(
              true
            );
          }
          if (q.expectVisuals.callTree === true) {
            expect(
              scenes.some(
                (s) => s.recursion?.hasMultiBranch === true && s.recursion.callTree !== null
              )
            ).toBe(true);
          } else if (q.expectVisuals.callTree === false) {
            expect(scenes.every((s) => s.recursion?.callTree === null || s.recursion === null)).toBe(
              true
            );
          }
          if (q.expectVisuals.math) {
            expect(scenes.some((s) => s.math !== null)).toBe(true);
          }
        },
        30000
      );
    });
  }
});
