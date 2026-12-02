import type {
  SupportedLanguage,
  TraceCapabilities,
  TraceRequest,
  TraceResult,
} from '../../shared/contracts';

export type ExecutionMode = 'local-first' | 'remote-only';

export interface TraceClientOptions {
  /** Base backend origin or path (e.g. 'http://127.0.0.1:3001', 'https://api.example.com', or '/api'). */
  baseUrl?: string;
  /** API path prefix on the backend (default: '/api'). */
  apiPrefix?: string;
  /** Optional custom fetch implementation (handy for testing or SSR). */
  fetchImpl?: typeof fetch;
  /** Optional extra headers merged into every request. */
  headers?: Record<string, string>;
  /** Request timeout in milliseconds (default: 20000). */
  timeoutMs?: number;
}

export interface TraceBackendClient {
  getBaseUrl(): string;
  trace(request: TraceRequest): Promise<TraceResult>;
  health(): Promise<boolean>;
  capabilities(): Promise<TraceCapabilities | null>;
}

function readEnv(key: string): string | undefined {
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (metaEnv && typeof metaEnv[key] === 'string') return metaEnv[key];
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key];
  }
  return undefined;
}

export function buildEndpointUrl(
  baseUrl = '',
  apiPrefix = '/api',
  route: '/trace' | '/health' | '/capabilities'
): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPrefix = apiPrefix.trim() === '/' ? '' : apiPrefix.trim().replace(/\/+$/, '');

  if (!cleanBase) {
    return `${cleanPrefix}${route}`;
  }
  if (cleanPrefix && cleanBase.endsWith(cleanPrefix)) {
    return `${cleanBase}${route}`;
  }
  return `${cleanBase}${cleanPrefix}${route}`;
}

export function createHttpTraceClient(options: TraceClientOptions = {}): TraceBackendClient {
  const baseUrl = options.baseUrl ?? readEnv('VITE_TRACE_API_URL') ?? '';
  const apiPrefix = options.apiPrefix ?? '/api';
  const fetchFn = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const extraHeaders = options.headers ?? {};
  const timeoutMs = options.timeoutMs ?? 20000;

  return {
    getBaseUrl() {
      return buildEndpointUrl(baseUrl, apiPrefix, '/trace').replace(/\/trace$/, '');
    },

    async trace(request: TraceRequest): Promise<TraceResult> {
      const url = buildEndpointUrl(baseUrl, apiPrefix, '/trace');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const resp = await fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...extraHeaders,
          },
          body: JSON.stringify(request),
          signal: controller.signal,
        });

        if (!resp.ok) {
          const text = await resp.text();
          return {
            language: request.language as SupportedLanguage,
            status: 'error',
            truncatedReason: null,
            error: `Trace server error (${resp.status}): ${text}`,
            frames: [],
          };
        }

        return (await resp.json()) as TraceResult;
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        return {
          language: request.language as SupportedLanguage,
          status: 'error',
          truncatedReason: isAbort ? 'TIMEOUT' : null,
          error: isAbort
            ? `Backend request timed out after ${Math.round(timeoutMs / 1000)}s`
            : err instanceof Error
              ? `Trace backend unreachable (${url}): ${err.message}`
              : `Trace backend unreachable (${url})`,
          frames: [],
        };
      } finally {
        clearTimeout(timer);
      }
    },

    async health(): Promise<boolean> {
      const url = buildEndpointUrl(baseUrl, apiPrefix, '/health');
      try {
        const resp = await fetchFn(url, { headers: extraHeaders });
        if (!resp.ok) return false;
        const body = (await resp.json()) as { ok?: boolean };
        return Boolean(body?.ok);
      } catch {
        return false;
      }
    },

    async capabilities(): Promise<TraceCapabilities | null> {
      const url = buildEndpointUrl(baseUrl, apiPrefix, '/capabilities');
      try {
        const resp = await fetchFn(url, { headers: extraHeaders });
        if (!resp.ok) return null;
        return (await resp.json()) as TraceCapabilities;
      } catch {
        return null;
      }
    },
  };
}

let activeClient: TraceBackendClient = createHttpTraceClient();
let activeMode: ExecutionMode =
  readEnv('VITE_TRACE_EXECUTION_MODE') === 'remote-only' ? 'remote-only' : 'local-first';

export function getDefaultTraceClient(): TraceBackendClient {
  return activeClient;
}

export function setDefaultTraceClient(client: TraceBackendClient): void {
  activeClient = client;
}

export function setTraceBackendUrl(baseUrl: string, apiPrefix = '/api'): void {
  activeClient = createHttpTraceClient({ baseUrl, apiPrefix });
}

export function getTraceBackendUrl(): string {
  return activeClient.getBaseUrl();
}

export function setExecutionMode(mode: ExecutionMode): void {
  activeMode = mode;
}

export function getExecutionMode(): ExecutionMode {
  return activeMode;
}

