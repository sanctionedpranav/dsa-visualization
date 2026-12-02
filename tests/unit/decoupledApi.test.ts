import { describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { createTraceHandler, getCapabilities, traceCode } from '../../server/app';
import { runJsTraceServer } from '../../server/runners/jsRunner';
import {
  createHttpTraceClient,
  getExecutionMode,
  getTraceBackendUrl,
  runTrace,
  setExecutionMode,
  setTraceBackendUrl,
} from '../../client/engine/runner';
import { buildEndpointUrl } from '../../client/engine/traceClient';

function invokeHandler(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  }
): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter() as unknown as http.IncomingMessage;
    req.method = opts.method;
    req.url = opts.url;
    req.headers = opts.headers ?? {};

    const responseHeaders: Record<string, string> = {};
    let statusCode = 200;
    const chunks: string[] = [];

    const res = {
      setHeader(name: string, val: string) {
        responseHeaders[name.toLowerCase()] = val;
      },
      writeHead(code: number) {
        statusCode = code;
      },
      end(data?: string | Buffer) {
        if (data) chunks.push(typeof data === 'string' ? data : data.toString('utf-8'));
        resolve({ statusCode, headers: responseHeaders, body: chunks.join('') });
      },
    } as unknown as http.ServerResponse;

    handler(req, res).catch(reject);

    queueMicrotask(() => {
      if (opts.body !== undefined) {
        req.emit('data', Buffer.from(opts.body, 'utf-8'));
      }
      req.emit('end');
    });
  });
}

describe('Architecture & Decoupled API: Standalone Backend + TraceClient', () => {
  it('enforces strict decoupling boundaries: server/ and shared/ never import from client/', async () => {
    async function collectTsFiles(dir: string): Promise<string[]> {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          files.push(...(await collectTsFiles(full)));
        } else if (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) {
          files.push(full);
        }
      }
      return files;
    }

    const serverFiles = await collectTsFiles(path.resolve(process.cwd(), 'server'));
    const sharedFiles = await collectTsFiles(path.resolve(process.cwd(), 'shared'));

    for (const file of serverFiles) {
      const content = await fs.readFile(file, 'utf-8');
      expect(content).not.toMatch(/from\s+['"](?:\.\.\/)+(?:src|client)\b/);
    }
    for (const file of sharedFiles) {
      const content = await fs.readFile(file, 'utf-8');
      expect(content).not.toMatch(/from\s+['"](?:\.\.\/)+(?:src|client|server)\b/);
    }
  });

  it('runJsTraceServer runs JavaScript cleanly in isolated node:vm with MAX_STEPS protection', async () => {
    const res = await runJsTraceServer('let s = 0; for (let i = 1; i <= 4; i++) s += i; console.log(s);');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('10');

    const inf = await runJsTraceServer('while (true) {}', '', 25);
    expect(inf.truncatedReason).toBe('MAX_STEPS');
    expect(inf.frames).toHaveLength(25);
  });

  it('traceCode and getCapabilities support all 5 languages and custom injected runners', async () => {
    const caps = getCapabilities();
    expect(caps.languages).toEqual(['javascript', 'python', 'c', 'cpp', 'java']);
    expect(caps.maxStepsLimit).toBe(2000);

    const jsRes = await traceCode({ language: 'javascript', code: 'const x = 42; console.log(x);' });
    expect(jsRes.status).toBe('ok');
    expect(jsRes.frames[jsRes.frames.length - 1].stdout).toContain('42');

    const customSpy = jest.fn(async (code: string, _stdin: string, maxSteps: number) => ({
      language: 'python' as const,
      status: 'ok' as const,
      truncatedReason: null,
      frames: [{ step: 0, line: 1, stdout: `${code}:${maxSteps}`, stack: [], heap: {} }],
    }));

    const clamped = await traceCode(
      { language: 'python', code: 'pass', maxSteps: 999999 },
      { runners: { python: customSpy }, maxStepsLimit: 500 }
    );
    expect(customSpy).toHaveBeenCalledWith('pass', '', 500);
    expect(clamped.frames[0].stdout).toBe('pass:500');
  });

  it('createTraceHandler supports CORS preflight, multi-origin allowlist, custom basePath, health, capabilities, and validation errors', async () => {
    const handler = createTraceHandler({
      basePath: '/v2',
      corsOrigin: ['https://frontend-a.app', 'https://frontend-b.app'],
      maxBodyBytes: 120,
    });

    const preflight = await invokeHandler(handler, {
      method: 'OPTIONS',
      url: '/v2/trace',
      headers: { origin: 'https://frontend-b.app' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://frontend-b.app');
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');
    expect(preflight.headers['vary']).toBe('Origin');

    const health = await invokeHandler(handler, { method: 'GET', url: '/v2/health' });
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.body).ok).toBe(true);

    const caps = await invokeHandler(handler, { method: 'GET', url: '/v2/capabilities' });
    expect(caps.statusCode).toBe(200);
    expect(JSON.parse(caps.body).languages).toContain('javascript');

    const missingCode = await invokeHandler(handler, {
      method: 'POST',
      url: '/v2/trace',
      body: JSON.stringify({ language: 'javascript' }),
    });
    expect(missingCode.statusCode).toBe(400);

    const badLang = await invokeHandler(handler, {
      method: 'POST',
      url: '/v2/trace',
      body: JSON.stringify({ language: 'ruby', code: 'puts 1' }),
    });
    expect(badLang.statusCode).toBe(400);

    const tooLarge = await invokeHandler(handler, {
      method: 'POST',
      url: '/v2/trace',
      body: JSON.stringify({ language: 'javascript', code: 'x'.repeat(200) }),
    });
    expect(tooLarge.statusCode).toBe(413);

    const okTrace = await invokeHandler(handler, {
      method: 'POST',
      url: '/v2/trace',
      body: JSON.stringify({ language: 'javascript', code: 'console.log("hi");' }),
    });
    expect(okTrace.statusCode).toBe(200);
    const parsed = JSON.parse(okTrace.body);
    expect(parsed.status).toBe('ok');
    expect(parsed.frames[parsed.frames.length - 1].stdout).toContain('hi');

    const notFound = await invokeHandler(handler, { method: 'GET', url: '/v2/unknown' });
    expect(notFound.statusCode).toBe(404);

    // Trailing slash in CORS_ORIGIN must be normalized so browsers accept preflight/response
    const slashHandler = createTraceHandler({ corsOrigin: 'https://my-app.vercel.app/' });
    const slashHealth = await invokeHandler(slashHandler, { method: 'GET', url: '/api/health' });
    expect(slashHealth.headers['access-control-allow-origin']).toBe('https://my-app.vercel.app');
  });

  it('buildEndpointUrl and createHttpTraceClient connect cleanly to remote standalone origins', async () => {
    expect(buildEndpointUrl('', '/api', '/trace')).toBe('/api/trace');
    expect(buildEndpointUrl('https://api.example.com/', '/api', '/trace')).toBe(
      'https://api.example.com/api/trace'
    );
    expect(buildEndpointUrl('https://api.example.com/api', '/api', '/health')).toBe(
      'https://api.example.com/api/health'
    );
    expect(buildEndpointUrl('http://127.0.0.1:4000', '', '/capabilities')).toBe(
      'http://127.0.0.1:4000/capabilities'
    );

    const mockFetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/capabilities')) {
        return new Response(
          JSON.stringify({
            service: 'dsa-trace-api',
            version: '1.0.0',
            languages: ['javascript', 'python', 'c', 'cpp', 'java'],
            maxStepsLimit: 2000,
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ language: 'cpp', status: 'ok', truncatedReason: null, frames: [] }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const client = createHttpTraceClient({
      baseUrl: 'https://remote-runner.dev',
      fetchImpl: mockFetch,
      headers: { Authorization: 'Bearer tok' },
    });

    expect(client.getBaseUrl()).toBe('https://remote-runner.dev/api');
    expect(await client.health()).toBe(true);
    const caps = await client.capabilities();
    expect(caps?.languages).toContain('cpp');

    const res = await client.trace({ language: 'cpp', code: 'int main(){}' });
    expect(res.status).toBe('ok');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://remote-runner.dev/api/trace',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      })
    );
  });

  it('runTrace supports remote-only execution mode with runtime backend switching', async () => {
    const prevMode = getExecutionMode();
    const prevUrl = getTraceBackendUrl();
    try {
      const fakeRemoteClient = {
        getBaseUrl: () => 'http://remote.test/api',
        health: async () => true,
        capabilities: async () => null,
        trace: jest.fn(async () => ({
          language: 'javascript' as const,
          status: 'ok' as const,
          truncatedReason: null,
          frames: [{ step: 0, line: 1, stdout: 'remote-ok', stack: [], heap: {} }],
        })),
      };

      setExecutionMode('remote-only');
      setTraceBackendUrl('http://remote.test');
      expect(getTraceBackendUrl()).toBe('http://remote.test/api');

      const out = await runTrace('javascript', 'console.log(1);', '', 50, fakeRemoteClient);
      expect(fakeRemoteClient.trace).toHaveBeenCalled();
      expect(out.frames[0].stdout).toBe('remote-ok');
    } finally {
      setExecutionMode(prevMode);
      setTraceBackendUrl(prevUrl);
    }
  });
});
