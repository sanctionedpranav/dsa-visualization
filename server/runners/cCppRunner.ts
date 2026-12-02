import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TraceResult } from '../../shared/contracts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, 'cpp_instrumenter.py');

export function runCCppTrace(
  language: 'c' | 'cpp',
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
          language,
          status: 'error',
          truncatedReason: 'TIMEOUT',
          error: 'Execution timed out (45s compilation/run limit)',
          frames: [],
        });
      }
    }, 45000);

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
        const parsed = JSON.parse(stdout) as TraceResult;
        resolve(parsed);
      } catch {
        resolve({
          language,
          status: 'error',
          truncatedReason: null,
          error: stderr.trim() || stdout.trim() || 'Failed to trace C/C++ program',
          frames: [],
        });
      }
    });

    child.stdin.write(JSON.stringify({ language, code, stdin, maxSteps }));
    child.stdin.end();
  });
}

