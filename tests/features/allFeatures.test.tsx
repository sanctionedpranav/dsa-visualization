import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../../client/App';
import { LinkedListVisualizer } from '../../client/components/visualizers/LinkedListVisualizer';
import { MathVisualizer } from '../../client/components/visualizers/MathVisualizer';
import { PlaybackBar } from '../../client/components/PlaybackBar';
import { QueueVisualizer } from '../../client/components/visualizers/QueueVisualizer';
import { SplitDivider } from '../../client/components/ResizableSplit';
import { StackVisualizer } from '../../client/components/visualizers/StackVisualizer';
import { StringVisualizer } from '../../client/components/visualizers/StringVisualizer';
import { InspectorPane } from '../../client/components/InspectorPane';
import { TreeVisualizer } from '../../client/components/visualizers/TreeVisualizer';
import { VisualizerCanvas } from '../../client/components/visualizers/VisualizerCanvas';
import { CodeEditorPane } from '../../client/components/CodeEditorPane';

describe('Feature Suite: All UI Components, Controls, and Visualizers', () => {
  it('App renders strictly 3 resizable panes (2 SplitDividers), theme toggle, Reset Layout, Question Type, and Playback controls', () => {
    render(<App />);

    // Only 2 splitters -> 3 windows (Code Editor, Visualiser Canvas, Execution Inspector/Output)
    const separators = screen.getAllByRole('separator');
    expect(separators).toHaveLength(2);

    // Language and Question Type controls
    expect(screen.getByLabelText('Programming language')).toBeInTheDocument();
    expect(screen.getByLabelText('Question Type')).toBeInTheDocument();

    // Auto vs Step-by-Step + Step detail + Speed
    expect(screen.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Step-by-Step' })).toBeInTheDocument();
    expect(screen.getByLabelText('Steps')).toBeInTheDocument();
    expect(screen.getByLabelText('Speed')).toBeInTheDocument();

    // Theme toggle changes data-theme attribute
    const themeBtn = screen.getByRole('button', { name: /Switch to/i });
    fireEvent.click(themeBtn);
    expect(['light', 'dark']).toContain(document.documentElement.getAttribute('data-theme'));

    // Reset layout button present
    expect(screen.getByRole('button', { name: /Reset Layout/i })).toBeInTheDocument();
    // Backend status pill present
    expect(screen.getByLabelText('Backend connection status')).toBeInTheDocument();
  });

  it('PlaybackBar handles Auto/Step-by-Step switching, stepping, speed, and detail mode callbacks', () => {
    const onPlaybackModeChange = jest.fn();
    const onStepDetailChange = jest.fn();
    const onStepChange = jest.fn();
    const onTogglePlay = jest.fn();
    const onSpeedChange = jest.fn();

    render(
      <PlaybackBar
        totalSteps={12}
        rawTotalSteps={40}
        currentStep={3}
        currentLine={7}
        isPlaying={false}
        speedMs={1200}
        playbackMode="step"
        stepDetail="key"
        onPlaybackModeChange={onPlaybackModeChange}
        onStepDetailChange={onStepDetailChange}
        onStepChange={onStepChange}
        onTogglePlay={onTogglePlay}
        onSpeedChange={onSpeedChange}
      />
    );

    expect(screen.getByText(/Step 4\/12 · L7/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Step forward' }));
    expect(onStepChange).toHaveBeenCalledWith(4);

    fireEvent.click(screen.getByRole('button', { name: 'Step backward' }));
    expect(onStepChange).toHaveBeenCalledWith(2);

    fireEvent.click(screen.getByRole('button', { name: 'Jump forward 5 steps' }));
    expect(onStepChange).toHaveBeenCalledWith(8);

    fireEvent.click(screen.getByRole('button', { name: 'Reset to first step' }));
    expect(onStepChange).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByRole('button', { name: 'Play animation' }));
    expect(onTogglePlay).toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '500' } });
    expect(onSpeedChange).toHaveBeenCalledWith(500);

    fireEvent.change(screen.getByLabelText('Steps'), { target: { value: 'milestones' } });
    expect(onStepDetailChange).toHaveBeenCalledWith('milestones');
  });

  it('SplitDivider responds to keyboard Arrow keys and double-click reset', () => {
    const onDragDelta = jest.fn();
    const onKeyboardStep = jest.fn();
    const onReset = jest.fn();

    render(
      <SplitDivider
        orientation="vertical"
        label="Resize code editor"
        valueNow={42}
        valueMin={20}
        valueMax={75}
        onDragDelta={onDragDelta}
        onKeyboardStep={onKeyboardStep}
        onReset={onReset}
      />
    );

    const sep = screen.getByRole('separator');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(onKeyboardStep).toHaveBeenCalledWith(1);
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(onKeyboardStep).toHaveBeenCalledWith(-1);
    fireEvent.doubleClick(sep);
    expect(onReset).toHaveBeenCalled();
  });

  it('StackVisualizer, StringVisualizer, QueueVisualizer, LinkedListVisualizer, MathVisualizer, and InspectorPane render complete models', () => {
    render(
      <div>
        <StringVisualizer
          model={{
            id: 'str1',
            name: 's',
            chars: ['a', 'b', '#', 'c'],
            pointers: [{ name: 'ch', index: 2 }],
            highlights: [2],
            comparePair: [0, 3],
            writtenIndex: null,
            windowRange: [0, 3],
            fullValue: 'ab#c',
          }}
        />
        <StackVisualizer model={{ id: 's1', name: 'st', items: [10, 20], op: 'push' }} />
        <QueueVisualizer model={{ id: 'q1', name: 'q', items: [1, 2, 3], op: 'dequeue' }} />
        <LinkedListVisualizer
          model={{
            id: 'l1',
            name: 'head',
            hasCycle: true,
            nodes: [
              { id: 'n1', value: '5', nextId: 'n2', prevId: null, pointers: ['head'], highlighted: false },
              { id: 'n2', value: '9', nextId: 'n1', prevId: null, pointers: ['curr'], highlighted: true },
            ],
          }}
        />
        <MathVisualizer
          model={{
            id: 'm1',
            title: 'Euclidean GCD',
            variables: [{ name: 'a', value: 48, prevValue: 66, changed: true }],
            formula: 'rem = 48 % 18 → 12',
            modulo: { dividend: 48, divisor: 18, quotient: 2, remainder: 12 },
            digits: { name: 'x', value: 123, digits: ['1', '2', '3'], highlightLast: true },
            bits: { name: 'mask', value: 5, bits: '0101' },
            sieve: { name: 'isPrime', items: [{ index: 2, isPrime: true }, { index: 4, isPrime: false }], activeIndex: 2 },
            history: ['L3: rem = 48 % 18 → 12'],
          }}
        />
        <InspectorPane
          prevFrame={{
            step: 1,
            line: 4,
            stdout: '',
            stack: [{ fn: 'solve', locals: { idx: 1, maxArea: 0 } }],
            heap: {},
          }}
          frame={{
            step: 2,
            line: 5,
            stdout: 'hello trace\n',
            stack: [{ fn: 'solve', locals: { idx: 2, maxArea: 49, best: 7 } }],
            heap: {},
          }}
        />
        <VisualizerCanvas
          scene={{
            arrays: [],
            strings: [],
            stacks: [],
            queues: [],
            linkedLists: [],
            trees: [
              {
                id: 'bfs1',
                name: 'root',
                kind: 'data',
                root: {
                  id: 'r1',
                  value: '3',
                  pointers: [],
                  highlighted: false,
                  visitState: 'visited',
                  children: [
                    { id: 'r2', value: '9', pointers: ['node'], highlighted: true, visitState: 'visiting', children: [] },
                    { id: 'r3', value: '20', pointers: [], highlighted: false, visitState: 'queued', children: [] },
                  ],
                },
              },
            ],
            recursion: null,
            math: null,
            actionSummary: ['writer (0) < reader (4) → true'],
            stepDescription: 'writer (0) < reader (4) → true',
            conditionCallout: {
              expression: 'writer < reader',
              evaluated: 'writer (0) < reader (4)',
              result: true,
            },
          }}
          frame={{ step: 2, line: 5, stdout: '', stack: [], heap: {} }}
          speedMs={1200}
          isRunning={false}
        />
        <TreeVisualizer
          model={{
            id: 'tv2',
            name: 'tree',
            kind: 'data',
            root: {
              id: 't1',
              value: '10',
              pointers: [],
              highlighted: false,
              visitState: 'queued',
              children: [],
            },
          }}
        />
      </div>
    );

    expect(screen.getByLabelText('String s')).toBeInTheDocument();
    expect(screen.getByText('PUSH ↑')).toBeInTheDocument();
    expect(screen.getByText('← DEQUEUE')).toBeInTheDocument();
    expect(screen.getByText('Cycle detected')).toBeInTheDocument();
    expect(screen.getByText('Remainder: 12')).toBeInTheDocument();
    expect(screen.getByText(/LSB \(& 1\) = 1/)).toBeInTheDocument();
    expect(screen.getByText('hello trace')).toBeInTheDocument();
    expect(screen.getByText('solve()')).toBeInTheDocument();
    expect(screen.getByText('49')).toBeInTheDocument();
    expect(screen.getByText('new')).toBeInTheDocument();
    expect(screen.getByText(/✓ writer \(0\) < reader \(4\) → true/)).toBeInTheDocument();
    expect(screen.getAllByText('Queued').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Visiting').length).toBeGreaterThan(0);
  });

  it('PlaybackBar renders clickable timeline event markers for swaps, pushes, and returns', () => {
    const onStepChange = jest.fn();
    render(
      <PlaybackBar
        totalSteps={4}
        rawTotalSteps={4}
        currentStep={0}
        isPlaying={false}
        speedMs={1200}
        playbackMode="step"
        stepDetail="key"
        stepMarkers={[
          { kind: 'normal', label: 'Start' },
          { kind: 'swap', label: 'Swap a[0] and a[1]' },
          { kind: 'push', label: 'Push 5' },
          { kind: 'return', label: 'Return 10' },
        ]}
        onPlaybackModeChange={() => {}}
        onStepDetailChange={() => {}}
        onStepChange={onStepChange}
        onTogglePlay={() => {}}
        onSpeedChange={() => {}}
      />
    );

    const swapMarker = screen.getByRole('button', { name: 'Jump to step 2 (swap)' });
    fireEvent.click(swapMarker);
    expect(onStepChange).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to step 4 (return)' }));
    expect(onStepChange).toHaveBeenCalledWith(3);
  });

  it('CodeEditorPane renders auto-labeled LeetCode inputs and supports Ctrl+Enter run without Console Result banner', () => {
    const onStdinChange = jest.fn();
    const onRun = jest.fn();
    render(
      <div>
        <CodeEditorPane
          language="cpp"
          questionType="auto"
          code={`class Solution {\npublic:\n  bool backspaceCompare(string s, string t) { return s == t; }\n};`}
          stdin=""
          isRunning={false}
          isWakingBackend={false}
          isDark={false}
          onLanguageChange={() => {}}
          onQuestionTypeChange={() => {}}
          onCodeChange={() => {}}
          onStdinChange={onStdinChange}
          onRun={onRun}
        />
        <VisualizerCanvas
          scene={{
            arrays: [],
            strings: [],
            stacks: [],
            queues: [],
            linkedLists: [],
            trees: [],
            recursion: null,
            math: null,
            actionSummary: [],
            stepDescription: 'Done',
          }}
          frame={{ step: 4, line: 3, stdout: 'Output: [[3], [9, 20]]\n', stack: [], heap: {} }}
          speedMs={1200}
          isRunning={false}
        />
      </div>
    );

    const sInput = screen.getByLabelText('s =') as HTMLInputElement;
    expect(sInput.value).toBe('ab#c');
    const tInput = screen.getByLabelText('t =') as HTMLInputElement;
    expect(tInput.value).toBe('ad#c');

    fireEvent.change(tInput, { target: { value: 'xy#z' } });
    expect(onStdinChange).toHaveBeenCalledWith('ab#c\nxy#z');

    fireEvent.keyDown(screen.getByLabelText('Code editor'), { key: 'Enter', ctrlKey: true });
    expect(onRun).toHaveBeenCalled();

    expect(screen.queryByLabelText('Final result')).toBeNull();
  });

  it('VisualizerCanvas renders HashMap, HashSet, 2D Grid, Heap, and Graph visualizers', () => {
    render(
      <VisualizerCanvas
        scene={{
          arrays: [],
          strings: [],
          stacks: [],
          queues: [],
          linkedLists: [],
          trees: [],
          maps: [
            {
              id: 'mp',
              name: 'counts',
              typeName: 'unordered_map',
              entries: [
                { key: 'a', value: '2', isNew: false, changed: true },
                { key: 'b', value: '1', isNew: true, changed: false },
              ],
            },
          ],
          sets: [
            {
              id: 'st',
              name: 'visitedSet',
              typeName: 'unordered_set',
              items: [{ value: '10', isNew: true }],
            },
          ],
          grids: [
            {
              id: 'gr',
              name: 'dp',
              rows: [
                [1, 1],
                [1, 2],
              ],
              activeCell: [1, 1],
              changedCells: [[1, 1]],
              readCells: [],
            },
          ],
          heaps: [
            {
              id: 'hp',
              name: 'pq',
              typeName: 'priority_queue',
              items: [9, 4, 2],
              activeIndices: [0],
              root: {
                id: 'hp_h0',
                value: '9',
                pointers: ['top'],
                highlighted: true,
                children: [
                  { id: 'hp_h1', value: '4', pointers: [], highlighted: false, side: 'left', children: [] },
                  { id: 'hp_h2', value: '2', pointers: [], highlighted: false, side: 'right', children: [] },
                ],
              },
            },
          ],
          graphs: [
            {
              id: 'g0',
              name: 'adj',
              directed: true,
              weighted: true,
              nodes: [
                { id: '0', label: '0', highlighted: true },
                { id: '1', label: '1', visited: true },
              ],
              edges: [{ from: '0', to: '1', weight: '7' }],
            },
          ],
          recursion: null,
          math: null,
          actionSummary: [],
          stepDescription: 'Inspect collections',
        }}
        frame={{ step: 1, line: 1, stdout: '', stack: [], heap: {} }}
        speedMs={1200}
        isRunning={false}
      />
    );

    expect(screen.getByLabelText('HashMap counts')).toBeInTheDocument();
    expect(screen.getByLabelText('HashSet visitedSet')).toBeInTheDocument();
    expect(screen.getByLabelText('Grid dp')).toBeInTheDocument();
    expect(screen.getByLabelText('Heap pq')).toBeInTheDocument();
    expect(screen.getByLabelText('Graph adj')).toBeInTheDocument();
    expect(screen.getByText('2 × 2')).toBeInTheDocument();
  });

  it('LinkedListVisualizer and TreeVisualizer provide interactive zoom/pan controls and Array/String render sliding window brackets', () => {
    const listModel = {
      id: 'll_wide',
      name: 'head',
      hasCycle: false,
      nodes: [1, 2, 3, 4, 5, 6].map((v, i, arr) => ({
        id: `n${v}`,
        value: String(v),
        nextId: i + 1 < arr.length ? `n${arr[i + 1]}` : null,
        prevId: null,
        pointers: i === 0 ? ['head'] : [],
        highlighted: false,
      })),
    };
    const recTreeModel = {
      id: 'rec_wide',
      name: 'fib(...) recursion tree',
      kind: 'recursion' as const,
      returningEdge: null,
      root: {
        id: 'rt0',
        value: '4',
        pointers: [],
        highlighted: true,
        status: 'active' as const,
        children: [
          { id: 'rt1', value: '3', pointers: [], highlighted: false, children: [] },
          { id: 'rt2', value: '2', pointers: [], highlighted: false, children: [] },
        ],
      },
    };
    render(
      <VisualizerCanvas
        scene={{
          arrays: [
            {
              id: 'arr_win',
              name: 'nums',
              values: [1, 3, 2, 5, 4],
              itemIds: ['i0', 'i1', 'i2', 'i3', 'i4'],
              pointers: [
                { name: 'left', index: 1 },
                { name: 'right', index: 3 },
              ],
              highlights: [1, 3],
              comparedIndices: [1, 3],
              comparePair: [1, 3],
              swappedIndices: null,
              writtenIndex: null,
              windowRange: [1, 3],
            },
          ],
          strings: [
            {
              id: 'str_win',
              name: 's',
              chars: ['a', 'b', 'c', 'a', 'b'],
              pointers: [
                { name: 'left', index: 0 },
                { name: 'right', index: 2 },
              ],
              highlights: [0, 2],
              comparePair: null,
              writtenIndex: null,
              windowRange: [0, 2],
              fullValue: 'abcab',
            },
          ],
          stacks: [],
          queues: [],
          linkedLists: [listModel],
          trees: [],
          recursion: {
            frames: [{ depth: 1, fn: 'fib', summary: 'n=4', isActive: true, isRecursive: true }],
            hasRecursion: true,
            hasMultiBranch: true,
            op: null,
            phase: 'building',
            maxDepth: 2,
            callTree: recTreeModel,
          },
          math: null,
          actionSummary: [],
          stepDescription: 'Sliding window & zoom controls',
        }}
        frame={{ step: 1, line: 1, stdout: '', stack: [], heap: {} }}
        speedMs={1200}
        isRunning={false}
      />
    );

    // Zoom controls on both LinkedListVisualizer and Recursion TreeVisualizer
    const zoomInButtons = screen.getAllByRole('button', { name: 'Zoom in' });
    expect(zoomInButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(zoomInButtons[0]);
    expect(screen.getByText('120%')).toBeInTheDocument();

    const resetBtn = screen.getByRole('button', { name: 'Reset zoom and pan' });
    fireEvent.click(resetBtn);
    expect(screen.queryByText('120%')).toBeNull();

    // Sliding window brackets on both ArrayVisualizer (alongside COMPARE) and StringVisualizer
    expect(screen.getByLabelText('Sliding window [1..3]')).toBeInTheDocument();
    expect(screen.getByLabelText('Sliding window [0..2]')).toBeInTheDocument();
    expect(screen.getAllByText('Window').length).toBeGreaterThanOrEqual(2);
  });

  it('CodeEditorPane warns when pasted Java code does not match selected C++ language and offers 1-click switch', () => {
    const onLanguageChange = jest.fn();
    render(
      <CodeEditorPane
        language="cpp"
        questionType="auto"
        code={`class Solution {\n  public ListNode partition(ListNode head, int x) {\n    ListNode left = new ListNode(0);\n    return left.next;\n  }\n}`}
        stdin=""
        isRunning={false}
        isDark={false}
        onLanguageChange={onLanguageChange}
        onQuestionTypeChange={() => {}}
        onCodeChange={() => {}}
        onStdinChange={() => {}}
        onRun={() => {}}
      />
    );

    expect(screen.getByLabelText('Language mismatch hint')).toBeInTheDocument();
    const switchBtn = screen.getByRole('button', { name: 'Switch to Java' });
    fireEvent.click(switchBtn);
    expect(onLanguageChange).toHaveBeenCalledWith('java');
  });

  it('App supports Expand Canvas toggle and InspectorPane supports panel tabs, size presets, and step change pills', () => {
    render(<App />);

    const expandBtn = screen.getByRole('button', { name: /Expand Canvas/i });
    expect(expandBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(expandBtn);
    expect(screen.getByRole('button', { name: /Show Code/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Code editor')).toBeNull();

    // Inspector tabs allow focusing Console or Variables full-width and restoring All 3 Panels
    const consoleTab = screen.getByRole('tab', { name: /^Console/i });
    fireEvent.click(consoleTab);
    expect(screen.queryByText('Local Variables')).toBeNull();
    expect(screen.getByText('Console Output')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'All 3 Panels' }));
    expect(screen.getByText('Local Variables')).toBeInTheDocument();
    expect(screen.getByText('Call Stack (0)')).toBeInTheDocument();
    expect(screen.getByText('Console Output')).toBeInTheDocument();

    const collapseBtn = screen.getByRole('button', { name: 'Collapse inspector panel' });
    fireEvent.click(collapseBtn);
    expect(screen.queryByText('Local Variables')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand inspector panel' }));
    expect(screen.getByText('Local Variables')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reset Layout/i }));
    expect(screen.getByLabelText('Code editor')).toBeInTheDocument();
  });

  it('LinkedListVisualizer renders distinct Singly and Doubly Linked List visuals with dual next/prev arrows', () => {
    render(
      <div>
        <LinkedListVisualizer
          model={{
            id: 'singly_1',
            name: 'sHead',
            variant: 'singly',
            hasCycle: false,
            nodes: [
              { id: 's1', value: '1', nextId: 's2', prevId: null, pointers: ['sHead'], highlighted: false },
              { id: 's2', value: '2', nextId: null, prevId: null, pointers: [], highlighted: false },
            ],
          }}
        />
        <LinkedListVisualizer
          model={{
            id: 'doubly_1',
            name: 'dHead',
            variant: 'doubly',
            hasCycle: false,
            nodes: [
              { id: 'd1', value: '10', nextId: 'd2', prevId: null, pointers: ['dHead'], highlighted: false },
              { id: 'd2', value: '20', nextId: 'd3', prevId: 'd1', pointers: [], highlighted: false },
              { id: 'd3', value: '30', nextId: null, prevId: 'd2', pointers: ['tail'], highlighted: true },
            ],
          }}
        />
      </div>
    );

    expect(screen.getByText('Singly Linked List')).toBeInTheDocument();
    expect(screen.getByText('Doubly Linked List')).toBeInTheDocument();
    expect(screen.getByText('next')).toBeInTheDocument();
    expect(screen.getByText('prev')).toBeInTheDocument();
    expect(screen.getByLabelText('Doubly linked list dHead with 3 nodes')).toBeInTheDocument();
  });

  it('CodeEditorPane keeps multi-line Test Cases box open and preserves cycle pos line when editing params', () => {
    const onStdinChange = jest.fn();
    render(
      <CodeEditorPane
        language="java"
        questionType="linked-list"
        code={`class Solution {\n  public boolean hasCycle(ListNode head) { return false; }\n}`}
        stdin={'[3,2,0,-4]\n1'}
        isRunning={false}
        isDark={false}
        onLanguageChange={() => {}}
        onQuestionTypeChange={() => {}}
        onCodeChange={() => {}}
        onStdinChange={onStdinChange}
        onRun={() => {}}
      />
    );

    const box = screen.getByPlaceholderText(/\[3,2,0,-4\]/) as HTMLTextAreaElement;
    expect(box.value).toBe('[3,2,0,-4]\n1');

    const headInput = screen.getByLabelText('head =') as HTMLInputElement;
    expect(headInput.value).toBe('[3,2,0,-4]');
    fireEvent.change(headInput, { target: { value: '[1,2]' } });
    expect(onStdinChange).toHaveBeenCalledWith('[1,2]\n1');
  });

  it('LinkedListVisualizer hides red cycle arrow and Cycle detected badge until hasCycle becomes true', () => {
    const modelBase = {
      id: 'cyc_defer',
      name: 'listHead',
      variant: 'singly' as const,
      nodes: [
        { id: 'c0', value: '3', nextId: 'c1', prevId: null, pointers: ['listHead'], highlighted: false },
        { id: 'c1', value: '2', nextId: 'c2', prevId: null, pointers: [], highlighted: false },
        { id: 'c2', value: '-4', nextId: 'c1', prevId: null, pointers: [], highlighted: false },
      ],
    };
    const { container, rerender } = render(<LinkedListVisualizer model={{ ...modelBase, hasCycle: false }} />);
    expect(screen.queryByText('Cycle detected')).toBeNull();
    expect(container.querySelector('.stroke-rose-500')).toBeNull();

    rerender(<LinkedListVisualizer model={{ ...modelBase, hasCycle: true }} />);
    expect(screen.getByText('Cycle detected')).toBeInTheDocument();
    expect(container.querySelector('.stroke-rose-500')).not.toBeNull();
  });
});

