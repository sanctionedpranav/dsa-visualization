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
          frame={{
            step: 2,
            line: 5,
            stdout: 'hello trace\n',
            stack: [{ fn: 'solve', locals: { idx: 2 } }],
            heap: {},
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
  });
});

