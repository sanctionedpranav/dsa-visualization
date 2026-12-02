import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TraceResult } from '../../shared/contracts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, 'py_trace.py');

export function runPythonTraceServer(
  code: string,
  stdin = '',
  maxSteps = 1200
): Promise<TraceResult> {
  return new Promise((resolve) => {
    const child = spawn('python3', [SCRIPT_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill('SIGKILL');
        resolve({
          language: 'python',
          status: 'error',
          truncatedReason: 'TIMEOUT',
          error: 'Execution timed out (15s limit)',
          frames: [],
        });
      }
    }, 15000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('close', () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(stdout) as TraceResult);
      } catch {
        resolve({
          language: 'python',
          status: 'error',
          truncatedReason: null,
          error: stderr.trim() || stdout.trim() || 'Python trace failed',
          frames: [],
        });
      }
    });

    child.stdin.write(JSON.stringify({ code, stdin, maxSteps }));
    child.stdin.end();
  });
}

