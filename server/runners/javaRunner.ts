import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { TraceFrame, TraceResult } from '../../shared/contracts';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.resolve(__dirname, '../.cache/java');
const INSTRUMENTER_JAVA = path.join(__dirname, 'JavaInstrumenter.java');
const RT_JAVA = path.join(__dirname, '__DsaRt.java');

let compiledToolsPromise: Promise<void> | null = null;

async function ensureJavaToolsCompiled(): Promise<void> {
  if (!compiledToolsPromise) {
    compiledToolsPromise = (async () => {
      await fs.mkdir(CACHE_DIR, { recursive: true });
      await execFileAsync('javac', ['-d', CACHE_DIR, INSTRUMENTER_JAVA, RT_JAVA], {
        timeout: 20000,
      });
    })().catch((err) => {
      compiledToolsPromise = null;
      throw err;
    });
  }
  return compiledToolsPromise;
}

function stripJavaComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
}

function detectJavaClassName(code: string): string {
  const clean = stripJavaComments(code);
  const pubMatch = clean.match(/\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
  if (pubMatch) return pubMatch[1];
  const clsMatch = clean.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
  if (clsMatch) return clsMatch[1];
  return 'Main';
}

function hasMainMethod(code: string): boolean {
  const clean = stripJavaComments(code);
  return /\bpublic\s+static\s+void\s+main\s*\(/.test(clean);
}

const JAVA_TREENODE_SRC = `
public class TreeNode {
    public int val;
    public TreeNode left;
    public TreeNode right;
    public TreeNode() {}
    public TreeNode(int val) { this.val = val; }
    public TreeNode(int val, TreeNode left, TreeNode right) {
        this.val = val;
        this.left = left;
        this.right = right;
    }
}
`;

const JAVA_LISTNODE_SRC = `
public class ListNode {
    public int val;
    public ListNode next;
    public ListNode() {}
    public ListNode(int val) { this.val = val; }
    public ListNode(int val, ListNode next) {
        this.val = val;
        this.next = next;
    }
}
`;

function buildJavaLeetCodeMain(solutionClass: string, stdinText: string): string {
  const javaStringItems = stdinText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => JSON.stringify(s))
    .join(', ');
  return `
import java.lang.reflect.*;
import java.util.*;

public class __DsaLeetCodeMain {
    private static List<String> splitTopLevel(String raw) {
        String s = raw.trim();
        if (s.startsWith("[") && s.endsWith("]")) s = s.substring(1, s.length() - 1).trim();
        List<String> out = new ArrayList<>();
        if (s.isEmpty()) return out;
        int depth = 0;
        boolean inStr = false;
        StringBuilder cur = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' && (i == 0 || s.charAt(i - 1) != '\\\\')) inStr = !inStr;
            if (!inStr) {
                if (c == '[' || c == '{') depth++;
                else if (c == ']' || c == '}') depth--;
                else if (c == ',' && depth == 0) {
                    out.add(cur.toString().trim());
                    cur.setLength(0);
                    continue;
                }
            }
            cur.append(c);
        }
        if (cur.length() > 0) out.add(cur.toString().trim());
        return out;
    }

    private static Object buildTree(String raw) throws Exception {
        List<String> parts = raw == null ? List.of("3","9","20","null","null","15","7") : splitTopLevel(raw);
        if (parts.isEmpty() || parts.get(0).equals("null")) return null;
        Class<?> cls = Class.forName("TreeNode");
        Constructor<?> ctor = cls.getConstructor(int.class);
        Field leftF = cls.getField("left");
        Field rightF = cls.getField("right");
        Object root = ctor.newInstance(Integer.parseInt(parts.get(0)));
        Queue<Object> q = new ArrayDeque<>();
        q.add(root);
        int i = 1;
        while (!q.isEmpty() && i < parts.size()) {
            Object cur = q.poll();
            if (i < parts.size() && !parts.get(i).equals("null")) {
                Object l = ctor.newInstance(Integer.parseInt(parts.get(i)));
                leftF.set(cur, l);
                q.add(l);
            }
            i++;
            if (i < parts.size() && !parts.get(i).equals("null")) {
                Object r = ctor.newInstance(Integer.parseInt(parts.get(i)));
                rightF.set(cur, r);
                q.add(r);
            }
            i++;
        }
        return root;
    }

    private static Object buildList(String raw) throws Exception {
        List<String> parts = raw == null ? List.of("10","20","30","40","50") : splitTopLevel(raw);
        Class<?> cls = Class.forName("ListNode");
        Constructor<?> ctor = cls.getConstructor(int.class);
        Field nextF = cls.getField("next");
        Object head = null, tail = null;
        for (String p : parts) {
            Object node = ctor.newInstance(Integer.parseInt(p));
            if (head == null) { head = node; tail = node; }
            else { nextF.set(tail, node); tail = node; }
        }
        return head;
    }

    private static int[] parseIntArray(String raw) {
        if (raw == null) return new int[]{2, 7, 11, 15};
        List<String> parts = splitTopLevel(raw);
        int[] res = new int[parts.size()];
        for (int i = 0; i < parts.size(); i++) res[i] = Integer.parseInt(parts.get(i));
        return res;
    }

    private static String formatResult(Object res) {
        if (res == null) return "null";
        String cn = res.getClass().getSimpleName();
        if (cn.equals("ListNode")) {
            try {
                List<String> vals = new ArrayList<>();
                Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
                Object cur = res;
                Field vf = res.getClass().getField("val");
                Field nf = res.getClass().getField("next");
                while (cur != null && vals.size() < 50) {
                    if (!seen.add(cur)) { vals.add("<cycle>"); break; }
                    vals.add(String.valueOf(vf.get(cur)));
                    cur = nf.get(cur);
                }
                return vals.toString();
            } catch (Exception ignored) {}
        }
        if (cn.equals("TreeNode")) {
            try {
                List<String> vals = new ArrayList<>();
                Queue<Object> q = new LinkedList<>();
                q.add(res);
                Field vf = res.getClass().getField("val");
                Field lf = res.getClass().getField("left");
                Field rf = res.getClass().getField("right");
                while (!q.isEmpty() && vals.size() < 64) {
                    Object cur = q.poll();
                    if (cur == null) {
                        vals.add("null");
                    } else {
                        vals.add(String.valueOf(vf.get(cur)));
                        q.add(lf.get(cur));
                        q.add(rf.get(cur));
                    }
                }
                while (!vals.isEmpty() && vals.get(vals.size() - 1).equals("null")) {
                    vals.remove(vals.size() - 1);
                }
                return vals.toString();
            } catch (Exception ignored) {}
        }
        if (res instanceof int[]) return Arrays.toString((int[]) res);
        if (res.getClass().isArray()) return Arrays.deepToString((Object[]) res);
        return String.valueOf(res);
    }

    public static void main(String[] args) throws Exception {
        String[] stdinLines = new String[]{${javaStringItems}};
        Class<?> solCls = Class.forName("${solutionClass}");
        Object sol = solCls.getDeclaredConstructor().newInstance();
        Method target = null;
        for (Method m : solCls.getDeclaredMethods()) {
            if (Modifier.isPublic(m.getModifiers())) { target = m; break; }
        }
        if (target == null) {
            for (Method m : solCls.getDeclaredMethods()) { target = m; break; }
        }
        if (target == null) throw new RuntimeException("No method found in ${solutionClass}");
        target.setAccessible(true);

        Parameter[] params = target.getParameters();
        Object[] callArgs = new Object[params.length];
        List<Object> watchKv = new ArrayList<>();

        for (int i = 0; i < params.length; i++) {
            String raw = i < stdinLines.length ? stdinLines[i] : null;
            Class<?> pt = params[i].getType();
            String tn = pt.getSimpleName();
            if (tn.equals("TreeNode")) {
                Object t = buildTree(raw);
                callArgs[i] = t;
                watchKv.add("tree"); watchKv.add(t);
            } else if (tn.equals("ListNode")) {
                Object l = buildList(raw);
                callArgs[i] = l;
                watchKv.add("listHead"); watchKv.add(l);
            } else if (pt == int[].class) {
                int[] a = parseIntArray(raw);
                callArgs[i] = a;
                watchKv.add("nums"); watchKv.add(a);
            } else if (pt == int[][].class) {
                int[][] m = new int[][]{{0,1},{0,2},{1,3},{2,3}};
                callArgs[i] = m;
                watchKv.add("grid"); watchKv.add(m);
            } else if (pt == String.class) {
                String s = raw != null ? raw.replaceAll("^\\"|\\"$", "") : "abcabcbb";
                callArgs[i] = s;
                watchKv.add("s"); watchKv.add(s);
            } else if (pt == int.class || pt == Integer.class) {
                int v = raw != null ? Integer.parseInt(raw) : 9;
                callArgs[i] = v;
                watchKv.add(params[i].getName()); watchKv.add(v);
            } else if (pt == boolean.class || pt == Boolean.class) {
                boolean b = raw != null && Boolean.parseBoolean(raw);
                callArgs[i] = b;
            } else if (List.class.isAssignableFrom(pt)) {
                int[] a = parseIntArray(raw);
                List<Integer> list = new ArrayList<>();
                for (int x : a) list.add(x);
                callArgs[i] = list;
                watchKv.add("nums"); watchKv.add(list);
            }
        }

        __DsaRt.enter("main");
        try {
            __DsaRt.trace(1, watchKv.toArray());
            Object res = target.invoke(sol, callArgs);
            if (target.getReturnType() != void.class) {
                System.out.println("Output: " + formatResult(res));
            }
            if (res != null && (res.getClass().getSimpleName().equals("ListNode") || res.getClass().getSimpleName().equals("TreeNode"))) {
                List<Object> postKv = new ArrayList<>();
                postKv.add("result");
                postKv.add(res);
                postKv.addAll(watchKv);
                __DsaRt.trace(1, postKv.toArray());
            } else {
                __DsaRt.trace(1, watchKv.toArray());
            }
        } finally {
            __DsaRt.exit();
        }
    }
}
`;
}

export async function runJavaTrace(
  code: string,
  stdin = '',
  maxSteps = 1200
): Promise<TraceResult> {
  await ensureJavaToolsCompiled();
  const tmpdir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-java-'));
  try {
    const className = detectJavaClassName(code);
    const isLeetCode = !hasMainMethod(code);
    const clean = stripJavaComments(code);

    // Prepend java.util import on line 1 without shifting line numbers if missing in LeetCode mode
    let effectiveCode = code;
    if (isLeetCode && !/\bimport\s+java\.util\.\*/.test(clean)) {
      effectiveCode = `import java.util.*; ${code}`;
    }

    const srcPath = path.join(tmpdir, `${className}.java`);
    const instPath = path.join(tmpdir, 'instrumented', `${className}.java`);
    const classesDir = path.join(tmpdir, 'classes');
    const tracePath = path.join(tmpdir, 'trace.jsonl');

    await fs.mkdir(path.dirname(instPath), { recursive: true });
    await fs.mkdir(classesDir, { recursive: true });
    await fs.writeFile(srcPath, effectiveCode, 'utf-8');

    const extraFiles: string[] = [];
    if (isLeetCode) {
      if (/\bTreeNode\b/.test(clean) && !/\bclass\s+TreeNode\b/.test(clean)) {
        const tnPath = path.join(tmpdir, 'TreeNode.java');
        await fs.writeFile(tnPath, JAVA_TREENODE_SRC, 'utf-8');
        extraFiles.push(tnPath);
      }
      if (/\bListNode\b/.test(clean) && !/\bclass\s+ListNode\b/.test(clean)) {
        const lnPath = path.join(tmpdir, 'ListNode.java');
        await fs.writeFile(lnPath, JAVA_LISTNODE_SRC, 'utf-8');
        extraFiles.push(lnPath);
      }
      const mainPath = path.join(tmpdir, '__DsaLeetCodeMain.java');
      await fs.writeFile(mainPath, buildJavaLeetCodeMain(className, stdin), 'utf-8');
      extraFiles.push(mainPath);
    }

    // Compile helper classes first so JavaInstrumenter's javac task resolves symbols cleanly
    if (extraFiles.length > 0) {
      const preFiles = extraFiles.filter((f) => !f.endsWith('__DsaLeetCodeMain.java'));
      if (preFiles.length > 0) {
        await execFileAsync('javac', ['-J-Xmx128m', '-d', classesDir, ...preFiles], { timeout: 25000 });
      }
    }

    try {
      await execFileAsync(
        'java',
        ['-Xmx128m', '-cp', CACHE_DIR, 'JavaInstrumenter', srcPath, instPath],
        { timeout: 25000 }
      );
    } catch (err: unknown) {
      const e = err as { stderr?: string; message?: string };
      return {
        language: 'java',
        status: 'error',
        truncatedReason: null,
        error: (e.stderr || e.message || 'Java syntax error').trim(),
        frames: [],
      };
    }

    try {
      const compileCp = `${classesDir}${path.delimiter}${CACHE_DIR}`;
      const filesToCompile = [instPath, ...extraFiles];
      await execFileAsync(
        'javac',
        ['-J-Xmx128m', '-cp', compileCp, '-d', classesDir, ...filesToCompile],
        { timeout: 25000 }
      );
    } catch (err: unknown) {
      const e = err as { stderr?: string; message?: string };
      return {
        language: 'java',
        status: 'error',
        truncatedReason: null,
        error: (e.stderr || e.message || 'Java compilation error').trim(),
        frames: [],
      };
    }

    const cp = `${classesDir}${path.delimiter}${CACHE_DIR}`;
    const entryClass = isLeetCode ? '__DsaLeetCodeMain' : className;
    let truncatedReason: 'MAX_STEPS' | 'TIMEOUT' | null = null;
    let runtimeErr: string | undefined;

    await new Promise<void>((resolve) => {
      const child = spawn(
        'java',
        [
          '-Xmx128m',
          `-Ddsa.traceFile=${tracePath}`,
          `-Ddsa.maxSteps=${maxSteps}`,
          '-cp',
          cp,
          entryClass,
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] }
      );

      let stderr = '';
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          truncatedReason = 'TIMEOUT';
          runtimeErr = 'Execution timed out (12s limit)';
          child.kill('SIGKILL');
          resolve();
        }
      }, 12000);

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      child.on('close', (exitCode) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (exitCode !== 0 && !stderr.includes('MaxStepsError')) {
          runtimeErr = stderr.trim() || `Java exited with code ${exitCode}`;
        }
        resolve();
      });

      child.stdin.write(isLeetCode ? '' : stdin);
      child.stdin.end();
    });

    const frames: TraceFrame[] = [];
    try {
      const raw = await fs.readFile(tracePath, 'utf-8');
      for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        if (!s) continue;
        if (s === '__DSA_MAX_STEPS__') {
          truncatedReason = 'MAX_STEPS';
          break;
        }
        try {
          frames.push(JSON.parse(s) as TraceFrame);
        } catch {
          // ignore malformed line
        }
      }
    } catch {
      // trace file might not exist if error occurred immediately
    }

    return {
      language: 'java',
      status: runtimeErr && frames.length === 0 ? 'error' : 'ok',
      truncatedReason,
      error: runtimeErr,
      frames,
    };
  } finally {
    await fs.rm(tmpdir, { recursive: true, force: true }).catch(() => {});
  }
}
