import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, Maximize2, Minimize2, Moon, Sparkles, Sun } from 'lucide-react';
import { CodeEditorPane } from './components/CodeEditorPane';
import { InspectorPane } from './components/InspectorPane';
import { PlaybackBar, type PlaybackMode } from './components/PlaybackBar';
import { SplitDivider } from './components/ResizableSplit';
import { VisualizerCanvas } from './components/visualizers/VisualizerCanvas';
import { compactTraceFrames, type StepDetailMode } from './engine/compactTrace';
import { detectSceneForFrames, parseVizHints } from './engine/detector';
import { getDefaultTraceClient, runTrace } from './engine/runner';
import { STARTER_CODE } from './presets/starters';
import type { QuestionType, StepMarkerKind, SupportedLanguage, TraceFrame } from './types/trace';

const DEFAULT_LEFT_PCT = 34;
const DEFAULT_INSPECTOR_H = 220;

function loadStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const val = Number(raw);
    if (Number.isFinite(val)) return Math.min(max, Math.max(min, val));
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function App() {
  const [language, setLanguage] = useState<SupportedLanguage>('javascript');
  const [questionType, setQuestionType] = useState<QuestionType>('auto');
  const [code, setCode] = useState<string>(STARTER_CODE.javascript);
  const [stdin, setStdin] = useState<string>('');

  const [rawFrames, setRawFrames] = useState<TraceFrame[]>([]);
  const [stepDetail, setStepDetail] = useState<StepDetailMode>('key');
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('auto');
  const [speedMs, setSpeedMs] = useState<number>(1200);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isSlowRun, setIsSlowRun] = useState<boolean>(false);
  const [backendStatus, setBackendStatus] = useState<'waking' | 'ready' | 'offline'>('waking');
  const [error, setError] = useState<string | undefined>(undefined);
  const [truncatedReason, setTruncatedReason] = useState<'MAX_STEPS' | 'TIMEOUT' | null>(null);

  const mainRef = useRef<HTMLElement | null>(null);
  const [leftPct, setLeftPct] = useState<number>(() =>
    loadStoredNumber('dsa_left_pct_v2', DEFAULT_LEFT_PCT, 18, 70)
  );
  const [inspectorHeight, setInspectorHeight] = useState<number>(() =>
    loadStoredNumber('dsa_inspector_h_v2', DEFAULT_INSPECTOR_H, 100, 480)
  );
  const [focusCanvas, setFocusCanvas] = useState<boolean>(false);
  const [inspectorSizeMode, setInspectorSizeMode] = useState<'normal' | 'tall' | 'collapsed'>('normal');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('dsa_left_pct_v2', String(Math.round(leftPct)));
    } catch {
      // ignore
    }
  }, [leftPct]);

  useEffect(() => {
    try {
      localStorage.setItem('dsa_inspector_h_v2', String(Math.round(inspectorHeight)));
    } catch {
      // ignore
    }
  }, [inspectorHeight]);

  const [themePref, setThemePref] = useState<'system' | 'light' | 'dark'>('system');
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => setSystemDark(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDark = themePref === 'system' ? systemDark : themePref === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    if (themePref === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themePref);
    }
  }, [themePref]);

  useEffect(() => {
    if (typeof fetch !== 'function') {
      setBackendStatus('offline');
      return;
    }
    let cancelled = false;
    const ping = async () => {
      const ok = await getDefaultTraceClient().health();
      if (cancelled) return;
      if (ok) {
        setBackendStatus('ready');
      } else {
        setBackendStatus('offline');
      }
    };
    void ping();
    return () => {
      cancelled = true;
    };
  }, []);

  const frames = useMemo(
    () => compactTraceFrames(rawFrames, stepDetail, code),
    [rawFrames, stepDetail, code]
  );

  const handleRun = useCallback(
    async (targetLang: SupportedLanguage = language, targetCode: string = code, targetStdin: string = stdin) => {
      setIsPlaying(false);
      setIsRunning(true);
      setIsSlowRun(false);
      setError(undefined);
      setTruncatedReason(null);

      const slowTimer = setTimeout(() => {
        setIsSlowRun(true);
      }, 3000);

      try {
        const res = await runTrace(targetLang, targetCode, targetStdin);
        setRawFrames(res.frames);
        setCurrentStep(0);
        setError(res.error);
        setTruncatedReason(res.truncatedReason);
        if (res.status === 'ok' && targetLang !== 'javascript') {
          setBackendStatus('ready');
        }
        if (res.frames.length > 0 && res.status === 'ok' && playbackMode === 'auto') {
          setIsPlaying(true);
        }
      } finally {
        clearTimeout(slowTimer);
        setIsSlowRun(false);
        setIsRunning(false);
      }
    },
    [language, code, stdin, playbackMode]
  );

  useEffect(() => {
    if (!isPlaying || frames.length === 0) return;
    if (currentStep >= frames.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setCurrentStep((s) => Math.min(frames.length - 1, s + 1));
    }, speedMs);
    return () => clearTimeout(timer);
  }, [isPlaying, currentStep, frames.length, speedMs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.closest('.monaco-editor') ||
          target.getAttribute('role') === 'separator')
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentStep((s) => Math.min(Math.max(0, frames.length - 1), s + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentStep((s) => Math.max(0, s - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [frames.length]);

  const scenes = useMemo(() => {
    const hints = parseVizHints(code);
    return detectSceneForFrames(frames, hints, code, questionType);
  }, [frames, code, questionType]);

  const stepMarkers = useMemo(
    () =>
      scenes.map((sc) => {
        const hasSwap = sc.arrays.some((a) => a.swappedIndices !== null);
        const hasWrite =
          sc.arrays.some((a) => a.writtenIndex !== null) ||
          sc.strings.some((s) => s.writtenIndex !== null) ||
          (sc.grids?.some((g) => g.changedCells.length > 0) ?? false);
        const hasPush =
          sc.stacks.some((st) => st.op === 'push') ||
          sc.queues.some((q) => q.op === 'enqueue') ||
          (sc.maps?.some((m) => m.entries.some((e) => e.isNew || e.changed)) ?? false) ||
          (sc.sets?.some((s) => s.items.some((i) => i.isNew)) ?? false);
        const hasPop =
          sc.stacks.some((st) => st.op === 'pop') || sc.queues.some((q) => q.op === 'dequeue');
        const hasReturn =
          sc.recursion?.op === 'pop' || Boolean(sc.recursion?.callTree?.returningEdge);

        const kind: StepMarkerKind = hasSwap
          ? 'swap'
          : hasWrite
            ? 'write'
            : hasPush
              ? 'push'
              : hasPop
                ? 'pop'
                : hasReturn
                  ? 'return'
                  : 'normal';
        return { kind, label: sc.stepDescription };
      }),
    [scenes]
  );

  const currentFrame = frames[currentStep];
  const prevFrame = currentStep > 0 ? frames[currentStep - 1] : undefined;
  const currentScene = scenes[currentStep] ?? {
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
  };

  const handleLanguageChange = (nextLang: SupportedLanguage) => {
    const prevStarter = STARTER_CODE[language].trim();
    if (!code.trim() || code.trim() === prevStarter) {
      setCode(STARTER_CODE[nextLang]);
    }
    setLanguage(nextLang);
  };

  const resetLayout = () => {
    setFocusCanvas(false);
    setInspectorSizeMode('normal');
    setLeftPct(DEFAULT_LEFT_PCT);
    setInspectorHeight(DEFAULT_INSPECTOR_H);
  };

  const effectiveInspectorH =
    inspectorSizeMode === 'collapsed'
      ? 40
      : inspectorSizeMode === 'tall'
        ? Math.max(inspectorHeight, 330)
        : inspectorHeight;

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header
        className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight">DSA Motion Studio</h1>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Execution-Trace Visualizer · JS, Python, C, C++, Java
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            role="status"
            aria-label="Backend connection status"
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-muted)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                backendStatus === 'ready'
                  ? 'bg-emerald-500'
                  : backendStatus === 'waking'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-slate-400'
              }`}
            />
            {isRunning && isSlowRun
              ? 'Waking backend…'
              : backendStatus === 'ready'
                ? 'Backend ready'
                : backendStatus === 'waking'
                  ? 'Waking backend…'
                  : 'Local JS ready'}
          </span>

          <span className="hidden text-xs xl:inline" style={{ color: 'var(--text-secondary)' }}>
            Shortcuts: <kbd className="rounded border px-1 py-0.5 text-[10px]">Ctrl/⌘+Enter</kbd> Run ·{' '}
            <kbd className="rounded border px-1 py-0.5 text-[10px]">Space</kbd> Play/Pause ·{' '}
            <kbd className="rounded border px-1 py-0.5 text-[10px]">←</kbd>{' '}
            <kbd className="rounded border px-1 py-0.5 text-[10px]">→</kbd> Step
          </span>

          <button
            type="button"
            onClick={() => setFocusCanvas((v) => !v)}
            aria-pressed={focusCanvas}
            title={focusCanvas ? 'Show code editor alongside visual canvas' : 'Expand visual canvas and inspector across full width'}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-indigo-500/10 ${
              focusCanvas ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : ''
            }`}
            style={!focusCanvas ? { borderColor: 'var(--border-subtle)' } : undefined}
          >
            {focusCanvas ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Show Code</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Expand Canvas</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={resetLayout}
            title="Reset panel sizes to default"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-indigo-500/10"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Reset Layout</span>
          </button>

          <button
            type="button"
            onClick={() => setThemePref(isDark ? 'light' : 'dark')}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2.5 text-xs font-medium"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {isDark ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main
        ref={mainRef}
        className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row"
      >
        {/* Left pane: Code Editor */}
        {!focusCanvas && (
          <>
            <div
              className="min-h-[260px] shrink-0 overflow-hidden lg:min-h-0"
              style={isDesktop ? { width: `${leftPct}%` } : { height: '42%' }}
            >
              <CodeEditorPane
                language={language}
                questionType={questionType}
                code={code}
                stdin={stdin}
                activeLine={currentFrame?.line}
                isRunning={isRunning}
                isWakingBackend={isRunning && isSlowRun}
                isDark={isDark}
                onLanguageChange={handleLanguageChange}
                onQuestionTypeChange={setQuestionType}
                onCodeChange={setCode}
                onStdinChange={setStdin}
                onRun={() => void handleRun()}
              />
            </div>

            {/* Main Horizontal / Vertical Resizer */}
            <SplitDivider
              orientation={isDesktop ? 'vertical' : 'horizontal'}
              label="Resize code editor and visualizer workspace"
              valueNow={leftPct}
              valueMin={18}
              valueMax={70}
              onDragDelta={(delta) => {
                if (!isDesktop) return;
                const totalW = mainRef.current?.clientWidth || window.innerWidth || 1200;
                const dPct = (delta / totalW) * 100;
                setLeftPct((p) => Math.min(70, Math.max(18, p + dPct)));
              }}
              onKeyboardStep={(dir) => setLeftPct((p) => Math.min(70, Math.max(18, p + dir * 2)))}
              onReset={() => setLeftPct(DEFAULT_LEFT_PCT)}
            />
          </>
        )}

        {/* Right pane: Playback + Visualizer Canvas + Resizable Inspector */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <PlaybackBar
            totalSteps={frames.length}
            rawTotalSteps={rawFrames.length}
            currentStep={currentStep}
            currentLine={currentFrame?.line}
            isPlaying={isPlaying}
            speedMs={speedMs}
            playbackMode={playbackMode}
            stepDetail={stepDetail}
            stepMarkers={stepMarkers}
            onPlaybackModeChange={(mode) => {
              setPlaybackMode(mode);
              if (mode === 'step') {
                setIsPlaying(false);
              } else if (frames.length > 0) {
                if (currentStep >= frames.length - 1) setCurrentStep(0);
                setIsPlaying(true);
              }
            }}
            onStepDetailChange={(mode) => {
              setIsPlaying(false);
              setStepDetail(mode);
              setCurrentStep(0);
            }}
            onStepChange={(s) => {
              setIsPlaying(false);
              setCurrentStep(s);
            }}
            onTogglePlay={() => {
              if (currentStep >= frames.length - 1) setCurrentStep(0);
              setIsPlaying((p) => !p);
            }}
            onSpeedChange={setSpeedMs}
          />

          <div className="min-h-0 flex-1 overflow-hidden">
            <VisualizerCanvas
              scene={currentScene}
              frame={currentFrame}
              speedMs={speedMs}
              error={error}
              truncatedReason={truncatedReason}
              isRunning={isRunning}
            />
          </div>

          <SplitDivider
            orientation="horizontal"
            label="Resize visualizer canvas and execution inspector"
            valueNow={effectiveInspectorH}
            valueMin={90}
            valueMax={480}
            onDragDelta={(dy) => {
              setInspectorSizeMode('normal');
              setInspectorHeight((h) => Math.min(480, Math.max(100, h - dy)));
            }}
            onKeyboardStep={(dir) => {
              setInspectorSizeMode('normal');
              setInspectorHeight((h) => Math.min(480, Math.max(100, h - dir * 16)));
            }}
            onReset={() => {
              setInspectorSizeMode('normal');
              setInspectorHeight(DEFAULT_INSPECTOR_H);
            }}
          />

          <div className="shrink-0 overflow-hidden" style={{ height: `${effectiveInspectorH}px` }}>
            <InspectorPane
              frame={currentFrame}
              prevFrame={prevFrame}
              sizeMode={inspectorSizeMode}
              onSizeModeChange={setInspectorSizeMode}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
