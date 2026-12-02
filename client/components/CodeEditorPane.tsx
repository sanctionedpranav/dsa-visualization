import { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { ChevronDown, ChevronUp, Play } from 'lucide-react';
import type { QuestionType, SupportedLanguage } from '../types/trace';

interface Props {
  language: SupportedLanguage;
  questionType: QuestionType;
  code: string;
  stdin: string;
  activeLine?: number;
  isRunning: boolean;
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

export function CodeEditorPane({
  language,
  questionType,
  code,
  stdin,
  activeLine,
  isRunning,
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
  const [showStdin, setShowStdin] = useState(false);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    decorationsRef.current = editor.createDecorationsCollection([]) as unknown as {
      set: (d: unknown[]) => void;
    };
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
              <option value="recursion">Recursion</option>
              <option value="math">Math</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={onRun}
          disabled={isRunning}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {isRunning ? 'Tracing…' : 'Run & Animate'}
        </button>
      </div>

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
      </div>
    </section>
  );
}
