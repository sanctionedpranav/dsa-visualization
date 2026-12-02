import { useRef, useState } from 'react';

interface DividerProps {
  orientation: 'vertical' | 'horizontal';
  label: string;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onDragDelta: (deltaPx: number) => void;
  onKeyboardStep: (direction: -1 | 1) => void;
  onReset?: () => void;
}

/**
 * Accessible draggable splitter bar supporting pointer capture and Arrow-key resizing.
 * Note: `orientation="vertical"` means a vertical bar separating left/right panes.
 */
export function SplitDivider({
  orientation,
  label,
  valueNow,
  valueMin,
  valueMax,
  onDragDelta,
  onKeyboardStep,
  onReset,
}: DividerProps) {
  const [dragging, setDragging] = useState(false);
  const lastPosRef = useRef<number>(0);

  const isVerticalBar = orientation === 'vertical';

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={`${label}. Drag or use arrow keys to resize. Double-click to reset.`}
      aria-orientation={orientation}
      aria-valuenow={Math.round(valueNow)}
      aria-valuemin={Math.round(valueMin)}
      aria-valuemax={Math.round(valueMax)}
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        lastPosRef.current = isVerticalBar ? e.clientX : e.clientY;
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const pos = isVerticalBar ? e.clientX : e.clientY;
        const delta = pos - lastPosRef.current;
        if (delta !== 0) {
          lastPosRef.current = pos;
          onDragDelta(delta);
        }
      }}
      onLostPointerCapture={() => setDragging(false)}
      onKeyDown={(e) => {
        if (isVerticalBar) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onKeyboardStep(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onKeyboardStep(1);
          }
        } else {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onKeyboardStep(-1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onKeyboardStep(1);
          }
        }
      }}
      className={`group relative flex shrink-0 items-center justify-center transition-colors ${
        isVerticalBar
          ? 'w-2 cursor-col-resize hover:bg-indigo-500/20'
          : 'h-2 cursor-row-resize hover:bg-indigo-500/20'
      } ${dragging ? 'bg-indigo-500/30' : ''}`}
      style={{
        touchAction: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
        backgroundColor: dragging ? undefined : 'var(--border-subtle)',
      }}
    >
      <div
        aria-hidden="true"
        className={`rounded-full bg-slate-400/80 transition-colors group-hover:bg-indigo-500 ${
          isVerticalBar ? 'h-8 w-1' : 'h-1 w-8'
        } ${dragging ? 'bg-indigo-500' : ''}`}
      />
    </div>
  );
}
