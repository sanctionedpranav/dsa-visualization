import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { createTraceServer } from '../server/app';
import { compactTraceFrames } from '../client/engine/compactTrace';
import { detectSceneForFrames, parseVizHints } from '../client/engine/detector';
import { createHttpTraceClient } from '../client/engine/runner';
import type { DetectedScene, TraceFrame } from '../client/types/trace';
import { traceAnyLanguage } from './helpers/traceHelper';
import { QUESTIONS_70, type QuestionCategory } from './questions/questionsCatalog';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr !== 'string') {
        const p = addr.port;
        srv.close(() => resolve(p));
      } else {
        srv.close(() => reject(new Error('Could not acquire free port')));
      }
    });
    srv.on('error', reject);
  });
}

async function waitForHttpReady(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ProbeAuditReport {
  sectionBoxes: Array<{ label: string; box: Box }>;
  cardOverlaps: string[];
  callStackSideBySideViolation: string | null;
  arrayIssues: string[];
  stringIssues: string[];
  linkedListIssues: string[];
  stackIssues: string[];
  queueIssues: string[];
  treeIssues: string[];
  recursionIssues: string[];
  mathIssues: string[];
}

function hasAnyVisual(s: DetectedScene): boolean {
  return (
    s.arrays.length > 0 ||
    s.strings.length > 0 ||
    s.linkedLists.length > 0 ||
    s.stacks.length > 0 ||
    s.queues.length > 0 ||
    s.trees.length > 0 ||
    s.recursion !== null ||
    s.math !== null
  );
}

function pickInspectionStepIndices(scenes: DetectedScene[]): number[] {
  if (scenes.length === 0) return [];
  const chosen = new Set<number>();

  // First frame that has primary visuals in scope
  const richIdx = scenes.findIndex(hasAnyVisual);
  if (richIdx >= 0) chosen.add(richIdx);

  // Mid frame with comparison / swap / recursion push / returning edge / math modulo
  const activeIdx = scenes.findIndex(
    (s) =>
      hasAnyVisual(s) &&
      (s.arrays.some((a) => a.comparePair !== null || a.swappedIndices !== null) ||
        s.strings.some((st) => st.comparePair !== null || st.windowRange !== null || st.pointers.length > 0) ||
        Boolean(s.recursion?.callTree?.returningEdge) ||
        (s.recursion?.frames.length ?? 0) >= 2 ||
        Boolean(s.math?.modulo) ||
        Boolean(s.math?.sieve) ||
        s.stacks.some((st) => st.op === 'push') ||
        s.queues.some((q) => q.op === 'enqueue'))
  );
  if (activeIdx >= 0) chosen.add(activeIdx);

  // Unwinding recursion frame if available
  const fallIdx = scenes.findIndex((s) => s.recursion?.phase === 'falling');
  if (fallIdx >= 0) chosen.add(fallIdx);

  // Last frame that still has visual structures in scope
  for (let i = scenes.length - 1; i >= 0; i--) {
    if (hasAnyVisual(scenes[i])) {
      chosen.add(i);
      break;
    }
  }
  return Array.from(chosen);
}

describe('Browser Visual Placement & Layout Audit (Real Chrome Bounding Boxes)', () => {
  let viteProc: ChildProcess | null = null;
  let browser: Browser | null = null;
  let page: Page;
  let baseUrl = '';

  beforeAll(async () => {
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    viteProc = spawn(
      process.execPath,
      ['./node_modules/.bin/vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await waitForHttpReady(baseUrl, 25000);

    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
        void req.continue();
      } else {
        void req.abort();
      }
    });
  }, 45000);

  afterAll(async () => {
    await browser?.close();
    if (viteProc) {
      viteProc.kill('SIGTERM');
      viteProc = null;
    }
  }, 15000);

  it('App UI: enforces 3-window layout, zero overlapping panes, Question Type without Presets, and interactive splitter resizing', async () => {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('section[aria-label="Code editor"]');

    const layoutAudit = await page.evaluate(() => {
      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const overlaps = (a: NonNullable<ReturnType<typeof box>>, b: NonNullable<ReturnType<typeof box>>, tol = 1) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;

      const header = box(document.querySelector('header'));
      const editor = box(document.querySelector('section[aria-label="Code editor"]'));
      const inspector = box(document.querySelector('aside[aria-label="Execution inspector"]'));
      const separators = Array.from(document.querySelectorAll('[role="separator"]'));
      const qtOptions = Array.from(
        (document.getElementById('question-type-select') as HTMLSelectElement | null)?.options ?? []
      ).map((o) => o.value);
      const hasPresetText = /Load Preset Example/i.test(document.body.innerText);

      return {
        header,
        editor,
        inspector,
        separatorCount: separators.length,
        verticalSep: box(separators[0]),
        horizontalSep: box(separators[1]),
        qtOptions,
        hasPresetText,
        headerOverlapsEditor: header && editor ? overlaps(header, editor) : false,
        editorOverlapsInspector: editor && inspector ? overlaps(editor, inspector) : false,
        headerFitsViewport: header ? header.right <= window.innerWidth + 1 : false,
        inspectorFitsViewport: inspector ? inspector.bottom <= window.innerHeight + 1 : false,
      };
    });

    expect(layoutAudit.separatorCount).toBe(2);
    expect(layoutAudit.hasPresetText).toBe(false);
    expect(layoutAudit.qtOptions).toEqual([
      'auto',
      'array',
      'string',
      'linked-list',
      'stack',
      'queue',
      'tree',
      'recursion',
      'math',
    ]);
    expect(layoutAudit.headerOverlapsEditor).toBe(false);
    expect(layoutAudit.editorOverlapsInspector).toBe(false);
    expect(layoutAudit.headerFitsViewport).toBe(true);
    expect(layoutAudit.inspectorFitsViewport).toBe(true);
    expect(layoutAudit.editor!.width).toBeGreaterThan(450);
    expect(layoutAudit.inspector!.height).toBeGreaterThanOrEqual(150);

    // Drag vertical separator +120px right -> editor grows, inspector shrinks horizontally without overlap
    const vSep = layoutAudit.verticalSep!;
    await page.mouse.move(vSep.left + vSep.width / 2, vSep.top + vSep.height / 2);
    await page.mouse.down();
    await page.mouse.move(vSep.left + vSep.width / 2 + 120, vSep.top + vSep.height / 2, { steps: 6 });
    await page.mouse.up();

    // Drag horizontal separator -70px up -> inspector height increases cleanly
    const hSep = layoutAudit.horizontalSep!;
    await page.mouse.move(hSep.left + hSep.width / 2, hSep.top + hSep.height / 2);
    await page.mouse.down();
    await page.mouse.move(hSep.left + hSep.width / 2, hSep.top + hSep.height / 2 - 70, { steps: 6 });
    await page.mouse.up();

    const afterDrag = await page.evaluate(() => {
      const ed = document.querySelector('section[aria-label="Code editor"]')!.getBoundingClientRect();
      const insp = document.querySelector('aside[aria-label="Execution inspector"]')!.getBoundingClientRect();
      return { edWidth: ed.width, edRight: ed.right, inspLeft: insp.left, inspHeight: insp.height };
    });

    expect(afterDrag.edWidth).toBeGreaterThan(layoutAudit.editor!.width + 80);
    expect(afterDrag.inspHeight).toBeGreaterThan(layoutAudit.inspector!.height + 45);
    expect(afterDrag.edRight).toBeLessThanOrEqual(afterDrag.inspLeft + 10);

    // Click Reset Layout and verify restore
    await page.click('button[title="Reset panel sizes to default"]');
    const afterReset = await page.evaluate(() => {
      const ed = document.querySelector('section[aria-label="Code editor"]')!.getBoundingClientRect();
      const insp = document.querySelector('aside[aria-label="Execution inspector"]')!.getBoundingClientRect();
      return { edWidth: ed.width, inspHeight: insp.height };
    });
    expect(Math.abs(afterReset.edWidth - layoutAudit.editor!.width)).toBeLessThan(15);
    expect(Math.abs(afterReset.inspHeight - layoutAudit.inspector!.height)).toBeLessThan(10);
  }, 30000);

  it('Visual Placement Audit: renders all 70 questions across 7 categories in Chrome and verifies zero overlap & exact geometric placement', async () => {
    await page.goto(`${baseUrl}/tests/visual/probe.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as { __PROBE_READY__?: boolean }).__PROBE_READY__));

    const testedByCategory: Record<QuestionCategory, number> = {
      array: 0,
      string: 0,
      'linked-list': 0,
      stack: 0,
      queue: 0,
      tree: 0,
      recursion: 0,
      math: 0,
    };

    for (const q of QUESTIONS_70) {
      const res = await traceAnyLanguage(q.language, q.code, q.stdin ?? '', 1200);
      expect(res.status).toBe('ok');
      const compact = compactTraceFrames(res.frames, 'key', q.code);
      const scenes = detectSceneForFrames(compact, parseVizHints(q.code), q.code, q.questionType ?? 'auto');
      const stepIndices = pickInspectionStepIndices(scenes);
      expect(stepIndices.length).toBeGreaterThan(0);

      for (const idx of stepIndices) {
        const scene = scenes[idx];
        const frame = compact[idx];

        await page.evaluate(
          (s: DetectedScene, f: TraceFrame) => {
            window.__RENDER_SCENE__(s, f);
          },
          scene,
          frame
        );

        // Let React flush + Framer Motion spring settle
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 220)))
            )
        );

        const audit: ProbeAuditReport = await page.evaluate(() => {
          const toBox = (el: Element): Box => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
          };
          const overlaps = (a: Box, b: Box, tol = 2) =>
            a.width > 0 &&
            a.height > 0 &&
            b.width > 0 &&
            b.height > 0 &&
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;

          const sections = Array.from(document.querySelectorAll('#probe-root section[aria-label]'));
          const sectionBoxes = sections.map((s) => ({
            label: s.getAttribute('aria-label') || 'unknown',
            box: toBox(s),
          }));

          const cardOverlaps: string[] = [];
          for (let i = 0; i < sectionBoxes.length; i++) {
            for (let j = i + 1; j < sectionBoxes.length; j++) {
              if (overlaps(sectionBoxes[i].box, sectionBoxes[j].box)) {
                cardOverlaps.push(`${sectionBoxes[i].label} overlaps ${sectionBoxes[j].label}`);
              }
            }
          }

          let callStackSideBySideViolation: string | null = null;
          const callStackEntry = sectionBoxes.find((s) => s.label === 'Call Stack');
          const nonMathSiblings = sectionBoxes.filter(
            (s) => s.label !== 'Call Stack' && !s.label.startsWith('Math visualizer')
          );
          if (callStackEntry && nonMathSiblings.length > 0) {
            for (const sib of nonMathSiblings) {
              if (callStackEntry.box.right > sib.box.left + 2) {
                callStackSideBySideViolation = `Call Stack right (${callStackEntry.box.right.toFixed(1)}) > ${sib.label} left (${sib.box.left.toFixed(1)})`;
              }
            }
          }

          // Array geometric checks
          const arrayIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('Array '))) {
            const idxLabels = Array.from(sec.querySelectorAll('span')).filter((sp) =>
              /^\[\d+\]$/.test((sp.textContent || '').trim())
            );
            const idxBoxes = idxLabels.map((sp) => toBox(sp));
            for (let i = 1; i < idxBoxes.length; i++) {
              if (idxBoxes[i - 1].right > idxBoxes[i].left + 2) {
                arrayIssues.push(`Index [${i - 1}] overlaps [${i}]`);
              }
            }
            const bars = idxLabels.map((sp) => sp.previousElementSibling).filter((el): el is Element => el !== null);
            bars.forEach((bar, i) => {
              const bb = toBox(bar);
              if (bb.height < 40) arrayIssues.push(`Bar ${i} height clipped (${bb.height})`);
              if (bb.width < 40) arrayIssues.push(`Bar ${i} width clipped (${bb.width})`);
              if (idxBoxes[i] && idxBoxes[i].top < bb.bottom - 2) {
                arrayIssues.push(`Index [${i}] overlaps bar above it`);
              }
            });
          }

          // String character-tape checks
          const stringIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('String '))) {
            const idxLabels = Array.from(sec.querySelectorAll('span')).filter((sp) =>
              /^\[\d+\]$/.test((sp.textContent || '').trim())
            );
            const idxBoxes = idxLabels.map((sp) => toBox(sp));
            for (let i = 1; i < idxBoxes.length; i++) {
              if (idxBoxes[i - 1].right > idxBoxes[i].left + 2) {
                stringIssues.push(`Char index [${i - 1}] overlaps [${i}]`);
              }
            }
            const tiles = idxLabels.map((sp) => sp.previousElementSibling).filter((el): el is Element => el !== null);
            tiles.forEach((tile, i) => {
              const tb = toBox(tile);
              if (tb.height < 38 || tb.width < 38) stringIssues.push(`String tile ${i} clipped`);
              if (idxBoxes[i] && idxBoxes[i].top < tb.bottom - 2) {
                stringIssues.push(`String index [${i}] overlaps tile above`);
              }
            });
          }

          // Linked List checks
          const linkedListIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('Linked List '))) {
            const rects = Array.from(sec.querySelectorAll('svg rect[data-ll-node]')).map(toBox);
            for (let i = 1; i < rects.length; i++) {
              if (rects[i - 1].right > rects[i].left + 2) {
                linkedListIssues.push(`Node ${i - 1} overlaps node ${i}`);
              }
            }
            const ptrBadges = Array.from(sec.querySelectorAll('svg rect[data-ll-ptr]')).map(toBox);
            for (let i = 0; i < ptrBadges.length; i++) {
              for (let j = 0; j < rects.length; j++) {
                if (overlaps(ptrBadges[i], rects[j], 1)) {
                  linkedListIssues.push(`Pointer badge ${i} overlaps node ${j}`);
                }
              }
            }
          }

          // Stack checks
          const stackIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('Stack '))) {
            const topEl = Array.from(sec.querySelectorAll('div')).find((d) => d.textContent?.trim() === 'TOP ↓');
            const pit = topEl?.nextElementSibling;
            if (topEl && pit) {
              const tb = toBox(topEl);
              const pb = toBox(pit);
              if (tb.bottom > pb.top + 2) stackIssues.push('TOP label overlaps stack pit');
              const items = Array.from(pit.children).filter((c) => !/Empty stack/i.test(c.textContent || ''));
              const itemBoxes = items.map(toBox);
              for (const ib of itemBoxes) {
                if (ib.left < pb.left - 2 || ib.right > pb.right + 2) {
                  stackIssues.push('Stack item extends outside container width');
                }
              }
              for (let i = 0; i < itemBoxes.length; i++) {
                for (let j = i + 1; j < itemBoxes.length; j++) {
                  if (overlaps(itemBoxes[i], itemBoxes[j])) stackIssues.push('Stack items overlap');
                }
              }
            }
          }

          // Queue checks
          const queueIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('Queue '))) {
            const front = Array.from(sec.querySelectorAll('span')).find((sp) => sp.textContent?.includes('FRONT'));
            const rear = Array.from(sec.querySelectorAll('span')).find((sp) => sp.textContent?.includes('REAR'));
            if (front && rear && toBox(front).right > toBox(rear).left) {
              queueIssues.push('FRONT marker not left of REAR');
            }
            const chamber = front?.nextElementSibling;
            if (chamber) {
              const items = Array.from(chamber.children).filter((c) => !/Empty queue/i.test(c.textContent || ''));
              const boxes = items.map(toBox);
              for (let i = 1; i < boxes.length; i++) {
                if (boxes[i - 1].right > boxes[i].left + 2) {
                  queueIssues.push(`Queue item ${i - 1} overlaps item ${i}`);
                }
              }
            }
          }

          // Tree & Recursion Tree checks
          const treeIssues: string[] = [];
          for (const sec of sections.filter((s) => {
            const l = s.getAttribute('aria-label') || '';
            return l.startsWith('Tree ') || l.startsWith('Recursion Tree ');
          })) {
            const svg = sec.querySelector('svg');
            if (!svg) continue;
            const sb = toBox(sec);
            const svgb = toBox(svg);
            if (svgb.right > sb.right + 4) {
              treeIssues.push(`SVG right (${svgb.right.toFixed(1)}) overflows card (${sb.right.toFixed(1)})`);
            }
            const circles = Array.from(svg.querySelectorAll('circle')).map(toBox);
            for (let i = 0; i < circles.length; i++) {
              for (let j = i + 1; j < circles.length; j++) {
                if (overlaps(circles[i], circles[j], 1)) {
                  treeIssues.push(`Tree node circles ${i} and ${j} overlap`);
                }
              }
            }
            for (const circleEl of Array.from(svg.querySelectorAll('circle'))) {
              const labelEl = circleEl.nextElementSibling;
              if (labelEl && labelEl.tagName.toLowerCase() === 'text') {
                const cb = toBox(circleEl);
                const lb = toBox(labelEl);
                if (lb.left < cb.left - 2 || lb.right > cb.right + 2) {
                  treeIssues.push(
                    `Tree label "${labelEl.textContent}" (${lb.width.toFixed(1)}px) overflows circle (${cb.width.toFixed(1)}px)`
                  );
                }
              }
            }
            const retLabels = Array.from(svg.querySelectorAll('text'))
              .filter((t) => (t.textContent || '').includes('↩'))
              .map((t) => ({ text: t.textContent || '', box: toBox(t) }));
            for (let i = 0; i < retLabels.length; i++) {
              for (let j = i + 1; j < retLabels.length; j++) {
                if (overlaps(retLabels[i].box, retLabels[j].box, 1)) {
                  treeIssues.push(
                    `Return badges overlap: "${retLabels[i].text}" and "${retLabels[j].text}"`
                  );
                }
              }
            }
          }

          // Recursion Call Stack banner & frame stacking checks
          const recursionIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label') === 'Call Stack')) {
            const banner = Array.from(sec.querySelectorAll('span')).find((sp) =>
              /STACK (BUILDING|FALLING)/.test(sp.textContent || '')
            );
            if (!banner || toBox(banner).height <= 0) {
              recursionIssues.push('Missing BUILDING/FALLING phase banner');
            }
            const sb = toBox(sec);
            const depthRow = sec.querySelectorAll('div.rounded-lg');
            const frameBoxes = Array.from(depthRow).map(toBox);
            for (const fb of frameBoxes) {
              if (fb.right > sb.right + 2) recursionIssues.push('Recursion row overflows Call Stack card');
            }
          }

          // Math card checks
          const mathIssues: string[] = [];
          for (const sec of sections.filter((s) => s.getAttribute('aria-label')?.startsWith('Math visualizer'))) {
            const sb = toBox(sec);
            if (sb.height <= 0 || sb.width <= 0) mathIssues.push('Math visualizer has zero box');
          }

          return {
            sectionBoxes,
            cardOverlaps,
            callStackSideBySideViolation,
            arrayIssues,
            stringIssues,
            linkedListIssues,
            stackIssues,
            queueIssues,
            treeIssues,
            recursionIssues,
            mathIssues,
          };
        });

        if (audit.sectionBoxes.length === 0) {
          throw new Error(
            `Zero rendered sections for ${q.id} (${q.title}) step ${idx}: scene=${JSON.stringify({
              arrays: scene.arrays.length,
              ll: scene.linkedLists.length,
              st: scene.stacks.length,
              q: scene.queues.length,
              tr: scene.trees.length,
              rec: scene.recursion !== null,
              math: scene.math !== null,
            })} body="${await page.evaluate(() => document.getElementById('probe-root')?.innerText ?? '')}"`
          );
        }
        expect({ id: q.id, step: idx, issues: audit.cardOverlaps }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, v: audit.callStackSideBySideViolation }).toEqual({ id: q.id, step: idx, v: null });
        expect({ id: q.id, step: idx, issues: audit.arrayIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.stringIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.linkedListIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.stackIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.queueIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.treeIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.recursionIssues }).toEqual({ id: q.id, step: idx, issues: [] });
        expect({ id: q.id, step: idx, issues: audit.mathIssues }).toEqual({ id: q.id, step: idx, issues: [] });
      }

      testedByCategory[q.category] += 1;
    }

    for (const cat of Object.keys(testedByCategory) as QuestionCategory[]) {
      expect(testedByCategory[cat]).toBeGreaterThanOrEqual(10);
    }
  }, 180000);

  it('Standalone Backend API: runs independently on its own HTTP port with CORS, /api/capabilities, and multi-language /api/trace', async () => {
    const backendServer = createTraceServer({ corsOrigin: '*' });
    await new Promise<void>((resolve) => backendServer.listen(0, '127.0.0.1', resolve));
    const addr = backendServer.address();
    if (!addr || typeof addr === 'string') {
      backendServer.close();
      throw new Error('Failed to bind standalone backend server');
    }
    const backendOrigin = `http://127.0.0.1:${addr.port}`;

    try {
      // Simulate cross-origin CORS preflight from any external consumer
      const preflight = await fetch(`${backendOrigin}/api/trace`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://another-frontend.example.com' },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-origin')).toBe('*');

      const client = createHttpTraceClient({ baseUrl: backendOrigin });
      expect(await client.health()).toBe(true);
      const caps = await client.capabilities();
      expect(caps?.languages).toEqual(['javascript', 'python', 'c', 'cpp', 'java']);

      const jsOut = await client.trace({
        language: 'javascript',
        code: 'let a = [1, 2]; a.push(3); console.log(a.join(","));',
      });
      expect(jsOut.status).toBe('ok');
      expect(jsOut.frames[jsOut.frames.length - 1].stdout).toContain('1,2,3');

      const pyOut = await client.trace({
        language: 'python',
        code: 'x = 6 * 7\nprint("Ans:", x)',
      });
      expect(pyOut.status).toBe('ok');
      expect(pyOut.frames[pyOut.frames.length - 1].stdout).toContain('Ans: 42');
    } finally {
      await new Promise<void>((resolve) => backendServer.close(() => resolve()));
    }
  }, 30000);

  it('Tree Long-Label Visual Guard: node values stay inside circles and return labels never collide in Chrome', async () => {
    await page.goto(`${baseUrl}/tests/visual/probe.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as { __PROBE_READY__?: boolean }).__PROBE_READY__));

    const longLabelScene: DetectedScene = {
      arrays: [],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      math: null,
      actionSummary: ['Returned'],
      recursion: {
        frames: [{ depth: 1, fn: 'solve', summary: 'x=[2,1,+]', isActive: true, isRecursive: true }],
        hasRecursion: true,
        hasMultiBranch: true,
        op: 'pop',
        phase: 'falling',
        maxDepth: 2,
        callTree: {
          id: 'rectree_long',
          name: 'solve(...) recursion tree',
          kind: 'recursion',
          returningEdge: null,
          root: {
            id: 'r0',
            value: '[2,1,+]',
            pointers: [],
            highlighted: false,
            status: 'returned',
            returnLabel: 'return stack.top()',
            children: [
              {
                id: 'r1',
                value: '2',
                pointers: [],
                highlighted: false,
                status: 'returned',
                returnLabel: 'return first + second',
                children: [],
              },
              {
                id: 'r2',
                value: '3',
                pointers: [],
                highlighted: false,
                status: 'returned',
                returnLabel: 'return first * second',
                children: [],
              },
            ],
          },
        },
      },
    };

    const dummyFrame: TraceFrame = { step: 1, line: 1, stdout: '', stack: [], heap: {} };
    await page.evaluate((s, f) => window.__RENDER_SCENE__(s, f), longLabelScene, dummyFrame);
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 180))))
    );

    const issues = await page.evaluate(() => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

      const svg = document.querySelector('#probe-root svg')!;
      const errs: string[] = [];
      for (const circle of Array.from(svg.querySelectorAll('circle'))) {
        const txt = circle.nextElementSibling;
        if (txt) {
          const cb = box(circle);
          const tb = box(txt);
          if (tb.left < cb.left - 2 || tb.right > cb.right + 2) {
            errs.push(`overflow:${txt.textContent}`);
          }
        }
      }
      const rets = Array.from(svg.querySelectorAll('text'))
        .filter((t) => (t.textContent || '').includes('↩'))
        .map(box);
      for (let i = 0; i < rets.length; i++) {
        for (let j = i + 1; j < rets.length; j++) {
          if (overlaps(rets[i], rets[j])) errs.push(`retOverlap:${i}:${j}`);
        }
      }
      return errs;
    });

    expect(issues).toEqual([]);
  }, 20000);
});
