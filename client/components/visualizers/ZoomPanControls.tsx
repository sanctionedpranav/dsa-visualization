import { useCallback, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

export interface ZoomPanState {
  fitToView: boolean;
  zoom: number;
  pan: { x: number; y: number };
  isDragging: boolean;
  setFitToView: (updater: boolean | ((prev: boolean) => boolean)) => void;
  toggleFitToView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.4;
const ZOOM_STEP = 0.2;

/**
 * Shared zoom, fit-to-view, and click-drag pan state for wide/tall SVG visualizers.
 */
export function useZoomPan(initialFitToView = true): ZoomPanState {
  const [fitToView, setFitToView] = useState(initialFitToView);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const toggleFitToView = useCallback(() => {
    setFitToView((prev) => {
      const next = !prev;
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const zoomIn = useCallback(() => {
    setFitToView(false);
    setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100));
  }, []);

  const zoomOut = useCallback(() => {
    setFitToView(false);
    setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100));
  }, []);

  const resetView = useCallback(() => {
    setFitToView(initialFitToView);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [initialFitToView]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
      setIsDragging(true);
    },
    [pan.x, pan.y]
  );

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPan({
      x: drag.origX + (e.clientX - drag.startX),
      y: drag.origY + (e.clientY - drag.startY),
    });
  }, []);

  const stopDrag = useCallback(() => {
    if (dragRef.current) {
      dragRef.current = null;
      setIsDragging(false);
    }
  }, []);

  return {
    fitToView,
    zoom,
    pan,
    isDragging,
    setFitToView,
    toggleFitToView,
    zoomIn,
    zoomOut,
    resetView,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: stopDrag,
      onPointerCancel: stopDrag,
    },
  };
}

export function ZoomPanControls({ state }: { state: ZoomPanState }) {
  const { fitToView, zoom, pan, toggleFitToView, zoomIn, zoomOut, resetView } = state;
  const hasTransform = !fitToView || zoom !== 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={zoomOut}
        disabled={!fitToView && zoom <= MIN_ZOOM}
        aria-label="Zoom out"
        title="Zoom out"
        className="inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium hover:bg-indigo-500/10 disabled:opacity-40"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <ZoomOut className="h-3 w-3" aria-hidden="true" />
      </button>

      <span
        className="min-w-[40px] text-center font-mono text-[10.5px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        {fitToView ? 'Fit' : `${Math.round(zoom * 100)}%`}
      </span>

      <button
        type="button"
        onClick={zoomIn}
        disabled={!fitToView && zoom >= MAX_ZOOM}
        aria-label="Zoom in"
        title="Zoom in"
        className="inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium hover:bg-indigo-500/10 disabled:opacity-40"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <ZoomIn className="h-3 w-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={toggleFitToView}
        aria-pressed={fitToView}
        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium hover:bg-indigo-500/10"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {fitToView ? (
          <>
            <ZoomIn className="h-3 w-3" aria-hidden="true" />
            1:1 Size
          </>
        ) : (
          <>
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            Fit All
          </>
        )}
      </button>

      {hasTransform && (
        <button
          type="button"
          onClick={resetView}
          aria-label="Reset zoom and pan"
          title="Reset zoom and pan"
          className="inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium hover:bg-indigo-500/10"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function ZoomPanViewport({
  state,
  maxHeightClass = 'max-h-[520px]',
  children,
}: {
  state: ZoomPanState;
  maxHeightClass?: string;
  children: ReactNode;
}) {
  const { fitToView, pan, isDragging, handlers } = state;

  return (
    <div
      {...handlers}
      className={`${
        fitToView ? 'w-full overflow-hidden' : `overflow-auto ${maxHeightClass}`
      } select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      <div
        style={{
          transform: pan.x !== 0 || pan.y !== 0 ? `translate3d(${pan.x}px, ${pan.y}px, 0)` : undefined,
          transition: isDragging ? 'none' : 'transform 160ms ease-out',
        }}
      >
        {children}
      </div>
    </div>
  );
}

