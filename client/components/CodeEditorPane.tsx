import { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { AlertTriangle, ChevronDown, ChevronUp, Play } from 'lucide-react';
import { detectLikelyLanguage, parseLeetCodeParams } from '../engine/leetcodeParams';
import type { QuestionType, SupportedLanguage } from '../types/trace';

interface Props {
  language: SupportedLanguage;
  questionType: QuestionType;
  code: string;
  stdin: string;
  activeLine?: number;
  isRunning: boolean;
  isWakingBackend?: boolean;
  isDark: boolean;
  onLanguageChange: (lang: SupportedLanguage) => void;
  onQuestionTypeChange: (qt: QuestionType) => void;
  onCodeChange: (code: string) => void;
  onStdinChange: (stdin: string) => void;
  onRun: () => void;
}

const MONACO_LANG: Record<SupportedLanguage, string> = {
  javascript: 'javascript',
  python: 'python',
  c: 'c',
  cpp: 'cpp',
  java: 'java',
};

const LANG_DISPLAY: Record<SupportedLanguage, string> = {
  javascript: 'JavaScript',
  python: 'Python',
  c: 'C',
  cpp: 'C++ 17',
  java: 'Java',
};

export function CodeEditorPane({
  language,
  questionType,
  code,
  stdin,
  activeLine,
  isRunning,
  isWakingBackend = false,
  isDark,
  onLanguageChange,
  onQuestionTypeChange,
  onCodeChange,
  onStdinChange,
  onRun,
}: Props) {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationsRef = useRef<{ set: (d: unknown[]) => void } | null>(null);
  const onRunRef = useRef(onRun);
  onRunRef.current = onRun;
  const [showStdin, setShowStdin] = useState(false);

  const parsedParams = useMemo(() => parseLeetCodeParams(code, language), [code, language]);
  const likelyLanguage = useMemo(() => detectLikelyLanguage(code), [code]);
  const hasLangMismatch = likelyLanguage !== null && likelyLanguage !== language;
  const stdinLines = useMemo(() => (stdin.length > 0 ? stdin.split(/\r?\n/) : []), [stdin]);

  const handleParamChange = (paramIdx: number, nextVal: string) => {
    const nextLines = parsedParams.map((p, idx) =>
      idx === paramIdx ? nextVal : (stdinLines[idx] !== undefined ? stdinLines[idx] : p.defaultValue)
    );
    onStdinChange(nextLines.join('\n'));
  };

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    decorationsRef.current = editor.createDecorationsCollection([]) as unknown as {
      set: (d: unknown[]) => void;
    };
    if (monaco?.KeyMod && monaco?.KeyCode && typeof editor.addCommand === 'function') {
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        onRunRef.current();
      });
    }
  };

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const coll = decorationsRef.current;
    if (!editor || !monaco || !coll) return;

    if (!activeLine || activeLine < 1) {
      coll.set([]);
      return;
    }

    coll.set([
      {
        range: new monaco.Range(activeLine, 1, activeLine, 1),
        options: {
          isWholeLine: true,
          className: 'monaco-active-line-highlight',
          glyphMarginClassName: 'monaco-active-glyph',
        },
      },
    ]);
    editor.revealLineInCenterIfOutsideViewport(activeLine);
  }, [activeLine]);

  return (
    <section
      aria-label="Code editor"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          onRun();
        }
      }}
      className="flex h-full flex-col border-r"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="lang-select" className="sr-only">
            Programming language
          </label>
          <select
            id="lang-select"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
            className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--surface-muted)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value="javascript">JavaScript</option>
            <option value="python">Python</option>
            <option value="cpp">C++ 17</option>
            <option value="c">C</option>
            <option value="java">Java</option>
          </select>

          <div className="flex items-center gap-1.5">
            <label
              htmlFor="question-type-select"
              className="text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Question Type
            </label>
            <select
              id="question-type-select"
              value={questionType}
              onChange={(e) => onQuestionTypeChange(e.target.value as QuestionType)}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--surface-panel)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <option value="auto">Auto-Detect</option>
              <option value="array">Array</option>
              <option value="string">String</option>
              <option value="linked-list">Linked List</option>
              <option value="stack">Stack</option>
              <option value="queue">Queue</option>
              <option value="tree">Tree</option>
              <option value="graph">Graph</option>
              <option value="recursion">Recursion</option>
              <option value="math">Math</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={onRun}
          disabled={isRunning}
          title="Run & Animate (Ctrl/Cmd + Enter)"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {isRunning ? (isWakingBackend ? 'Waking backend…' : 'Tracing…') : 'Run & Animate'}
        </button>
      </div>

      {hasLangMismatch && likelyLanguage && (
        <div
          role="status"
          aria-label="Language mismatch hint"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            <span>
              Code looks like <strong>{LANG_DISPLAY[likelyLanguage]}</strong> (currently selected:{' '}
              {LANG_DISPLAY[language]}).
            </span>
          </span>
          <button
            type="button"
            onClick={() => onLanguageChange(likelyLanguage)}
            className="rounded-md bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-500"
          >
            Switch to {LANG_DISPLAY[likelyLanguage]}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <Editor
          height="100%"
          language={MONACO_LANG[language]}
          value={code}
          theme={isDark ? 'vs-dark' : 'vs'}
          onChange={(val) => onCodeChange(val ?? '')}
          onMount={handleMount}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineNumbers: 'on',
            glyphMargin: true,
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            padding: { top: 10 },
          }}
        />
      </div>

      <div className="border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        {parsedParams.length > 0 ? (
          <div className="px-3 py-2" aria-label="LeetCode parameter inputs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Function Inputs (auto-detected)
              </span>
              <button
                type="button"
                onClick={() => setShowStdin((v) => !v)}
                aria-expanded={showStdin}
                className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>Raw stdin</span>
                {showStdin ? (
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {parsedParams.map((param, idx) => {
                const lineVal = stdinLines[idx];
                const effectiveVal = lineVal !== undefined && stdin.length > 0 ? lineVal : param.defaultValue;
                return (
                  <div key={`${param.name}-${idx}`} className="flex items-center gap-1.5">
                    <label
                      htmlFor={`lc-param-${param.name}-${idx}`}
                      className="shrink-0 font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-300"
                      title={param.typeLabel}
                    >
                      {param.name} =
                    </label>
                    <input
                      id={`lc-param-${param.name}-${idx}`}
                      type="text"
                      value={effectiveVal}
                      placeholder={param.defaultValue}
                      onChange={(e) => handleParamChange(idx, e.target.value)}
                      className="min-w-0 flex-1 rounded-md border px-2 py-1 font-mono text-xs"
                      style={{
                        backgroundColor: 'var(--surface-muted)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                );
              })}
            </div>
            {showStdin && (
              <textarea
                id="stdin-box"
                rows={2}
                value={stdin}
                onChange={(e) => onStdinChange(e.target.value)}
                placeholder="Optional raw multi-line stdin..."
                className="mt-2 w-full rounded-lg border p-2 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--surface-muted)',
                  borderColor: 'var(--border-subtle)',
                }}
              />
            )}
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setShowStdin((v) => !v)}
              aria-expanded={showStdin}
              className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>Program Input (stdin)</span>
              {showStdin ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            {showStdin && (
              <div className="px-3 pb-2.5">
                <label htmlFor="stdin-box" className="sr-only">
                  Standard input lines
                </label>
                <textarea
                  id="stdin-box"
                  rows={3}
                  value={stdin}
                  onChange={(e) => onStdinChange(e.target.value)}
                  placeholder="Optional stdin or LeetCode inputs (one per line, e.g. [10,20,30,40])..."
                  className="w-full rounded-lg border p-2 font-mono text-xs"
                  style={{
                    backgroundColor: 'var(--surface-muted)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
