import { createTraceServer } from './app';

export {
  createTraceHandler,
  createTraceServer,
  DEFAULT_RUNNERS,
  getCapabilities,
  isSupportedLanguage,
  SERVICE_VERSION,
  traceCode,
} from './app';
export type {
  LanguageRunner,
  RunnerRegistry,
  TraceServerOptions,
  TraceServiceOptions,
} from './app';
export type {
  SupportedLanguage,
  TraceCapabilities,
  TraceFrame,
  TraceRequest,
  TraceResult,
} from '../shared/contracts';

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  /(?:server\/index\.[jt]s|server\/dist\/server\/index\.js)$/.test(
    process.argv[1].replace(/\\/g, '/')
  );

if (isDirectEntry) {
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '127.0.0.1';
  const rawCors = process.env.CORS_ORIGIN || '*';
  const corsOrigin = rawCors.includes(',')
    ? rawCors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : rawCors;
  const basePath = process.env.TRACE_BASE_PATH;
  const maxStepsLimit = process.env.MAX_STEPS_LIMIT
    ? Number(process.env.MAX_STEPS_LIMIT)
    : undefined;

  const server = createTraceServer({
    corsOrigin,
    basePath,
    maxStepsLimit,
  });

  server.listen(port, host, () => {
    console.log(`DSA trace server listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
