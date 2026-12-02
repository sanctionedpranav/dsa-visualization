import { useEffect } from 'react';

interface EditorProps {
  value?: string;
  language?: string;
  onChange?: (val: string | undefined) => void;
  onMount?: (editor: unknown, monaco: unknown) => void;
}

export default function MonacoEditorMock({ value = '', language, onChange, onMount }: EditorProps) {
  useEffect(() => {
    if (onMount) {
      const fakeEditor = {
        createDecorationsCollection: () => ({ set: () => {} }),
        revealLineInCenterIfOutsideViewport: () => {},
      };
      const fakeMonaco = {
        Range: class Range {
          constructor(
            public startLineNumber: number,
            public startColumn: number,
            public endLineNumber: number,
            public endColumn: number
          ) {}
        },
      };
      onMount(fakeEditor, fakeMonaco);
    }
  }, [onMount]);

  return (
    <textarea
      aria-label="Monaco code editor mock"
      data-language={language}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  );
}
