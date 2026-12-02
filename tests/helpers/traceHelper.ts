import { runCCppTrace } from '../../server/runners/cCppRunner';
import { runJavaTrace } from '../../server/runners/javaRunner';
import { runPythonTraceServer } from '../../server/runners/pythonRunner';
import { executeInstrumentedJS } from '../../client/engine/jsInstrument';
import type { SupportedLanguage, TraceResult } from '../../client/types/trace';

export async function traceAnyLanguage(
  language: SupportedLanguage,
  code: string,
  stdin = '',
  maxSteps = 1200
): Promise<TraceResult> {
  if (language === 'javascript') {
    return executeInstrumentedJS(code, stdin, maxSteps);
  }
  if (language === 'python') {
    return runPythonTraceServer(code, stdin, maxSteps);
  }
  if (language === 'c' || language === 'cpp') {
    return runCCppTrace(language, code, stdin, maxSteps);
  }
  if (language === 'java') {
    return runJavaTrace(code, stdin, maxSteps);
  }
  throw new Error(`Unsupported language: ${String(language)}`);
}

