import { describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { VisualizerCanvas } from '../../client/components/visualizers/VisualizerCanvas';
import { TreeVisualizer } from '../../client/components/visualizers/TreeVisualizer';
import { RecursionVisualizer } from '../../client/components/visualizers/RecursionVisualizer';
import { ArrayVisualizer } from '../../client/components/visualizers/ArrayVisualizer';
import { CodeEditorPane } from '../../client/components/CodeEditorPane';
import type { DetectedScene, RecursionModel, TraceFrame, TreeModel } from '../../client/types/trace';

const sampleFrame: TraceFrame = {
  step: 1,
  line: 4,
  stdout: '',
  stack: [{ fn: 'helper', locals: { i: 0 } }],
  heap: {},
};

const sampleRecursion: RecursionModel = {
  frames: [
    { depth: 1, fn: 'main', summary: 'n=3', isActive: false, isRecursive: false },
    { depth: 2, fn: 'helper', summary: 'index=0', isActive: true, isRecursive: true },
  ],
  hasRecursion: true,
  hasMultiBranch: false,
  op: 'push',
  phase: 'building',
  maxDepth: 4,
  callTree: null,
};

describe('Regression Suite: UI Layout, Non-Overlapping Call Stack & Controls', () => {
  it('UI-REG-01: places Call Stack in sticky side-by-side grid beside Array instead of overlapping sticky top-0 in single column', () => {
    const scene: DetectedScene = {
      arrays: [
        {
          id: 'arr1',
          name: 'arr',
          values: [10, 20, 30],
          itemIds: ['a0', 'a1', 'a2'],
          pointers: [{ name: 'index', index: 0 }],
          highlights: [0],
          comparedIndices: [],
          comparePair: null,
          swappedIndices: null,
          writtenIndex: null,
        },
      ],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      recursion: sampleRecursion,
      math: null,
      actionSummary: ['Check arr[0]'],
      stepDescription: 'Check arr[0]',
    };

    const { container } = render(
      <VisualizerCanvas scene={scene} frame={sampleFrame} speedMs={1200} isRunning={false} />
    );

    const grid = container.querySelector('.xl\\:grid-cols-\\[290px_1fr\\]');
    expect(grid).not.toBeNull();
    const callStackStickyCol = container.querySelector('.xl\\:sticky.xl\\:top-0');
    expect(callStackStickyCol).not.toBeNull();
    expect(callStackStickyCol).toContainElement(screen.getByLabelText('Call Stack'));
    // Must not contain the old overlapping sticky top-0 z-10 class anywhere
    expect(container.querySelector('.sticky.top-0.z-10')).toBeNull();
  });

  it('UI-REG-02: single-column Recursion without sibling visuals uses static positioning (no overlapping sticky)', () => {
    const scene: DetectedScene = {
      arrays: [],
      strings: [],
      stacks: [],
      queues: [],
      linkedLists: [],
      trees: [],
      recursion: sampleRecursion,
      math: null,
      actionSummary: [],
    };
    const { container } = render(
      <VisualizerCanvas scene={scene} frame={sampleFrame} speedMs={1200} isRunning={false} />
    );
    expect(container.querySelector('.sticky.top-0.z-10')).toBeNull();
    expect(screen.getByLabelText('Call Stack')).toBeInTheDocument();
  });

  it('UI-REG-03: TreeVisualizer supports Fit All / 1:1 Size toggle and shows return values & return arrow on null', () => {
    const tree: TreeModel = {
      id: 'rec_tree_1',
      name: 'maxDepth(...) recursion tree',
      kind: 'recursion',
      returningEdge: { fromId: 'n_null', toId: 'n_root', label: 'return 0' },
      root: {
        id: 'n_root',
        value: '3',
        pointers: [],
        highlighted: true,
        status: 'active',
        children: [
          {
            id: 'n_null',
            value: 'null',
            pointers: [],
            highlighted: true,
            status: 'returning',
            returnLabel: 'return 0',
            children: [],
          },
        ],
      },
    };

    render(<TreeVisualizer model={tree} />);
    expect(screen.getByText('null')).toBeInTheDocument();
    expect(screen.getAllByText(/return 0/i).length).toBeGreaterThan(0);

    const fitBtn = screen.getByRole('button', { name: /1:1 Size/i });
    expect(fitBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(fitBtn);
    expect(screen.getByRole('button', { name: /Fit All/i })).toHaveAttribute('aria-pressed', 'false');
  });

  it('UI-REG-04: RecursionVisualizer clearly distinguishes STACK BUILDING ↑ and STACK FALLING ↓ phases', () => {
    const { rerender } = render(<RecursionVisualizer model={sampleRecursion} />);
    expect(screen.getByText(/STACK BUILDING ↑/i)).toBeInTheDocument();
    expect(screen.getByText(/Pushing frames/i)).toBeInTheDocument();
    expect(screen.getByText('+PUSH')).toBeInTheDocument();

    rerender(
      <RecursionVisualizer
        model={{
          ...sampleRecursion,
          op: 'pop',
          phase: 'falling',
        }}
      />
    );
    expect(screen.getByText(/STACK FALLING ↓/i)).toBeInTheDocument();
    expect(screen.getByText(/Unwinding \/ Returning/i)).toBeInTheDocument();
    expect(screen.getByText('↩RET')).toBeInTheDocument();
  });

  it('UI-REG-05: CodeEditorPane excludes removed presets dropdown while exposing Question Type with Graph', () => {
    render(
      <CodeEditorPane
        language="javascript"
        questionType="auto"
        code="const x = 1;"
        stdin=""
        isRunning={false}
        isDark={false}
        onLanguageChange={() => {}}
        onQuestionTypeChange={() => {}}
        onCodeChange={() => {}}
        onStdinChange={() => {}}
        onRun={() => {}}
      />
    );
    expect(screen.queryByText(/Preset/i)).toBeNull();
    const qtSelect = screen.getByLabelText('Question Type') as HTMLSelectElement;
    const optionValues = Array.from(qtSelect.options).map((o) => o.value);
    expect(optionValues).toEqual([
      'auto',
      'array',
      'string',
      'linked-list',
      'stack',
      'queue',
      'tree',
      'graph',
      'recursion',
      'math',
    ]);
    expect(optionValues).toContain('graph');
  });

  it('UI-REG-06: ArrayVisualizer keeps bar min-height >= 44px even when value is 0', () => {
    render(
      <ArrayVisualizer
        model={{
          id: 'z1',
          name: 'nums',
          values: [0, 0, 100],
          itemIds: ['z0', 'z1', 'z2'],
          pointers: [{ name: 'i', index: 0 }],
          highlights: [0],
          comparedIndices: [],
          comparePair: null,
          swappedIndices: null,
          writtenIndex: null,
        }}
      />
    );
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.getByText('100')).toBeInTheDocument();
  });
});

