import type { SupportedLanguage, TraceResult } from '../types/trace';
import {
  getDefaultTraceClient,
  getExecutionMode,
  type TraceBackendClient,
} from './traceClient';

export {
  createHttpTraceClient,
  getDefaultTraceClient,
  getExecutionMode,
  getTraceBackendUrl,
  setDefaultTraceClient,
  setExecutionMode,
  setTraceBackendUrl,
  type ExecutionMode,
  type TraceBackendClient,
  type TraceClientOptions,
} from './traceClient';

let nextRequestId = 1;
let jsWorker: Worker | null = null;
let pyWorker: Worker | null = null;

function getJsWorker(): Worker {
  if (!jsWorker) {
    jsWorker = new Worker(new URL('./jsWorker.ts', import.meta.url), { type: 'module' });
  }
  return jsWorker;
}

function getPyWorker(): Worker {
  if (!pyWorker) {
    pyWorker = new Worker(new URL('./pyWorker.ts', import.meta.url), { type: 'module' });
  }
  return pyWorker;
}

function runInWorker(
  workerGetter: () => Worker,
  resetWorker: () => void,
  code: string,
  stdin: string,
  maxSteps: number,
  timeoutMs: number
): Promise<{ result?: TraceResult; fallbackToServer?: boolean }> {
  return new Promise((resolve) => {
    const worker = workerGetter();
    const id = nextRequestId++;
    let done = false;

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resetWorker();
      resolve({
        result: {
          language: 'javascript',
          status: 'error',
          truncatedReason: 'TIMEOUT',
          error: `Execution timed out (${Math.round(timeoutMs / 1000)}s limit) — possible infinite loop`,
          frames: [],
        },
      });
    }, timeoutMs);

    const onMessage = (ev: MessageEvent<{ id: number; result?: TraceResult; fallbackToServer?: boolean }>) => {
      if (ev.data.id !== id || done) return;
      done = true;
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      resolve(ev.data);
    };

    const onError = (err: ErrorEvent) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      resolve({
        fallbackToServer: true,
        result: {
          language: 'python',
          status: 'error',
          truncatedReason: null,
          error: err.message,
          frames: [],
        },
      });
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ id, code, stdin, maxSteps });
  });
}

export async function runTrace(
  language: SupportedLanguage,
  code: string,
  stdin = '',
  maxSteps = 1200,
  client: TraceBackendClient = getDefaultTraceClient()
): Promise<TraceResult> {
  if (getExecutionMode() === 'remote-only') {
    return client.trace({ language, code, stdin, maxSteps });
  }

  if (language === 'javascript') {
    const res = await runInWorker(
      getJsWorker,
      () => {
        jsWorker?.terminate();
        jsWorker = null;
      },
      code,
      stdin,
      maxSteps,
      4500
    );
    return (
      res.result ?? {
        language: 'javascript',
        status: 'error',
        truncatedReason: null,
        error: 'Worker execution failed',
        frames: [],
      }
    );
  }

  if (language === 'python') {
    const res = await runInWorker(
      getPyWorker,
      () => {
        pyWorker?.terminate();
        pyWorker = null;
      },
      code,
      stdin,
      maxSteps,
      15000
    );
    if (res.fallbackToServer) {
      return client.trace({ language: 'python', code, stdin, maxSteps });
    }
    return (
      res.result ?? {
        language: 'python',
        status: 'error',
        truncatedReason: null,
        error: 'Python worker failed',
        frames: [],
      }
    );
  }

  return client.trace({ language, code, stdin, maxSteps });
}
