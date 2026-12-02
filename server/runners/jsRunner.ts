import vm from 'node:vm';
import type { TraceResult } from '../../shared/contracts';
import { executeInstrumentedJS, type JsCompileFn, type JsRunnerFn } from '../../shared/jsInstrument';

export function runJsTraceServer(
  code: string,
  stdin = '',
  maxSteps = 1200,
  timeoutMs = 4500
): Promise<TraceResult> {
  const vmCompileFn: JsCompileFn = (paramNames, bodySource) => {
    const context = vm.createContext({
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Map,
      Set,
      JSON,
      RegExp,
      Date,
      Error,
      TypeError,
      RangeError,
      SyntaxError,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
      Infinity,
      NaN,
      undefined,
    });
    const wrapperSource = `(function(${paramNames.join(',')}) {\n${bodySource}\n})`;
    const compiled = vm.runInContext(wrapperSource, context, {
      timeout: timeoutMs,
      displayErrors: true,
    }) as JsRunnerFn;

    // Invoke via a helper bound to the same timeout-enforced context
    return (...args: unknown[]) => {
      context.__dsaFn = compiled;
      context.__dsaArgs = args;
      return vm.runInContext('__dsaFn(...__dsaArgs)', context, {
        timeout: timeoutMs,
        displayErrors: true,
      });
    };
  };

  return Promise.resolve(executeInstrumentedJS(code, stdin, maxSteps, vmCompileFn));
}

