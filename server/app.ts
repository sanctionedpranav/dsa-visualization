import http from 'node:http';
import type {
  SupportedLanguage,
  TraceCapabilities,
  TraceRequest,
  TraceResult,
} from '../shared/contracts';
import { runCCppTrace } from './runners/cCppRunner';
import { runJavaTrace } from './runners/javaRunner';
import { runJsTraceServer } from './runners/jsRunner';
import { runPythonTraceServer } from './runners/pythonRunner';

export type LanguageRunner = (
  code: string,
  stdin: string,
  maxSteps: number
) => Promise<TraceResult>;

export type RunnerRegistry = Record<SupportedLanguage, LanguageRunner>;

export const DEFAULT_RUNNERS: RunnerRegistry = {
  javascript: (code, stdin, maxSteps) => runJsTraceServer(code, stdin, maxSteps),
  python: (code, stdin, maxSteps) => runPythonTraceServer(code, stdin, maxSteps),
  c: (code, stdin, maxSteps) => runCCppTrace('c', code, stdin, maxSteps),
  cpp: (code, stdin, maxSteps) => runCCppTrace('cpp', code, stdin, maxSteps),
  java: (code, stdin, maxSteps) => runJavaTrace(code, stdin, maxSteps),
};

export interface TraceServiceOptions {
  runners?: Partial<RunnerRegistry>;
  maxStepsLimit?: number;
}

export interface TraceServerOptions extends TraceServiceOptions {
  /** Base URL path prefix (default: '/api'). Use '' for root routes (/trace, /health). */
  basePath?: string;
  /** CORS Access-Control-Allow-Origin header value or origin allowlist (default: '*'). */
  corsOrigin?: string | string[];
  /** Maximum JSON payload size in bytes (default: 512 KB). */
  maxBodyBytes?: number;
}

export const SERVICE_VERSION = '1.0.0';
const DEFAULT_MAX_STEPS = 1200;
const DEFAULT_MAX_STEPS_LIMIT = 2000;
const DEFAULT_MAX_BODY_BYTES = 512 * 1024;

export function getCapabilities(options: TraceServiceOptions = {}): TraceCapabilities {
  const registry: RunnerRegistry = { ...DEFAULT_RUNNERS, ...options.runners };
  return {
    service: 'dsa-trace-api',
    version: SERVICE_VERSION,
    languages: Object.keys(registry) as SupportedLanguage[],
    maxStepsLimit: options.maxStepsLimit ?? DEFAULT_MAX_STEPS_LIMIT,
  };
}

export function isSupportedLanguage(
  lang: unknown,
  runners: RunnerRegistry = DEFAULT_RUNNERS
): lang is SupportedLanguage {
  return typeof lang === 'string' && Object.prototype.hasOwnProperty.call(runners, lang);
}

export async function traceCode(
  request: TraceRequest,
  options: TraceServiceOptions = {}
): Promise<TraceResult> {
  const registry: RunnerRegistry = { ...DEFAULT_RUNNERS, ...options.runners };
  const maxStepsLimit = options.maxStepsLimit ?? DEFAULT_MAX_STEPS_LIMIT;

  if (!isSupportedLanguage(request.language, registry)) {
    return {
      language: 'javascript',
      status: 'error',
      truncatedReason: null,
      error: `Unsupported language: ${String(request.language)}`,
      frames: [],
    };
  }

  const maxSteps = Math.min(
    Math.max(1, Number(request.maxSteps) || DEFAULT_MAX_STEPS),
    maxStepsLimit
  );
  const stdin = typeof request.stdin === 'string' ? request.stdin : '';

  return registry[request.language](request.code, stdin, maxSteps);
}

class HttpPayloadError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

function normalizeBasePath(basePath?: string): string {
  const raw = (basePath ?? '/api').trim();
  if (!raw || raw === '/') return '';
  return raw.startsWith('/') ? raw.replace(/\/+$/, '') : `/${raw.replace(/\/+$/, '')}`;
}

function readJsonBody(req: http.IncomingMessage, maxBodyBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = '';
    let aborted = false;
    req.on('data', (chunk: Buffer | string) => {
      if (aborted) return;
      raw += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      if (Buffer.byteLength(raw, 'utf-8') > maxBodyBytes) {
        aborted = true;
        reject(new HttpPayloadError(413, `Request payload exceeds ${maxBodyBytes} bytes`));
      }
    });
    req.on('end', () => {
      if (aborted) return;
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpPayloadError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function resolveCorsOrigin(
  reqOrigin: string | undefined,
  configured: string | string[]
): string {
  if (typeof configured === 'string') {
    const clean = normalizeOrigin(configured);
    return clean || '*';
  }
  const normalized = configured.map(normalizeOrigin).filter(Boolean);
  if (normalized.length === 0) return '*';
  const cleanReq = reqOrigin ? normalizeOrigin(reqOrigin) : undefined;
  if (cleanReq && normalized.includes(cleanReq)) return cleanReq;
  return normalized[0];
}

function applyCorsHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  corsOrigin: string | string[]
): void {
  const originHeader = resolveCorsOrigin(req.headers.origin, corsOrigin);
  res.setHeader('Access-Control-Allow-Origin', originHeader);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (originHeader !== '*') {
    res.setHeader('Vary', 'Origin');
  }
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(statusCode);
  res.end(JSON.stringify(body));
}

/**
 * Framework-agnostic HTTP request handler for tracing execution.
 * Mountable inside `http.createServer`, Express, Fastify, Connect, or Next custom servers.
 */
export function createTraceHandler(options: TraceServerOptions = {}) {
  const prefix = normalizeBasePath(options.basePath);
  const corsOrigin = options.corsOrigin ?? '*';
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const registry: RunnerRegistry = { ...DEFAULT_RUNNERS, ...options.runners };

  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    applyCorsHeaders(req, res, corsOrigin);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && (pathname === `${prefix}/health` || pathname === '/health')) {
      sendJson(res, 200, { ok: true, service: 'dsa-trace-api', version: SERVICE_VERSION });
      return;
    }

    if (
      req.method === 'GET' &&
      (pathname === `${prefix}/capabilities` || pathname === '/capabilities')
    ) {
      sendJson(res, 200, getCapabilities(options));
      return;
    }

    if (req.method === 'POST' && pathname === `${prefix}/trace`) {
      try {
        const body = (await readJsonBody(req, maxBodyBytes)) as Partial<TraceRequest> | null;
        if (!body || typeof body !== 'object') {
          sendJson(res, 400, { error: 'Expected JSON object payload' });
          return;
        }
        if (typeof body.code !== 'string' || body.code.length === 0) {
          sendJson(res, 400, { error: 'Missing code string' });
          return;
        }
        if (!isSupportedLanguage(body.language, registry)) {
          sendJson(res, 400, {
            error: `Unsupported language: ${String(body.language)}. Supported: ${Object.keys(registry).join(', ')}`,
          });
          return;
        }

        const result = await traceCode(
          {
            language: body.language,
            code: body.code,
            stdin: body.stdin,
            maxSteps: body.maxSteps,
          },
          options
        );
        sendJson(res, 200, result);
      } catch (err) {
        if (err instanceof HttpPayloadError) {
          sendJson(res, err.statusCode, { error: err.message });
          return;
        }
        sendJson(res, 500, {
          status: 'error',
          truncatedReason: null,
          error: err instanceof Error ? err.message : 'Internal server error',
          frames: [],
        });
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  };
}

export function createTraceServer(options: TraceServerOptions = {}): http.Server {
  return http.createServer(createTraceHandler(options));
}

