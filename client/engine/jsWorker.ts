import { executeInstrumentedJS } from './jsInstrument';

interface RunRequest {
  id: number;
  code: string;
  stdin?: string;
  maxSteps?: number;
}

self.onmessage = (event: MessageEvent<RunRequest>) => {
  const { id, code, stdin = '', maxSteps = 1200 } = event.data;
  const result = executeInstrumentedJS(code, stdin, maxSteps);
  self.postMessage({ id, result });
};

