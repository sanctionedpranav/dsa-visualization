import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { TraceFrame, TraceResult } from '../../shared/contracts';
import { normalizeTestCaseLines } from '../../shared/stdinNormalize';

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
      const rtClass = path.join(CACHE_DIR, '__DsaRt.class');
      const instClass = path.join(CACHE_DIR, 'JavaInstrumenter.class');
      let needsCompile = false;
      try {
        const [rtSrcStat, instSrcStat, rtClsStat, instClsStat] = await Promise.all([
          fs.stat(RT_JAVA),
          fs.stat(INSTRUMENTER_JAVA),
          fs.stat(rtClass),
          fs.stat(instClass),
        ]);
        if (rtSrcStat.mtimeMs > rtClsStat.mtimeMs || instSrcStat.mtimeMs > instClsStat.mtimeMs) {
          needsCompile = true;
        }
      } catch {
        needsCompile = true;
      }
      if (needsCompile) {
        await execFileAsync('javac', ['-J-Xmx128m', '-d', CACHE_DIR, INSTRUMENTER_JAVA, RT_JAVA], {
          timeout: 25000,
        });
      }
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

function detectJavaEntryMethodName(cleanCode: string): string {
  const declRe = /\bpublic\s+(?:static\s+)?[A-Za-z0-9_<>\[\]]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  const names: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = declRe.exec(cleanCode)) !== null) {
    if (m[1] !== 'main' && !names.includes(m[1])) names.push(m[1]);
  }
  if (names.length <= 1) return names[0] || '';
  const scored = names.map((name, idx) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const calls = cleanCode.match(new RegExp(`\\b${escaped}\\s*\\(`, 'g')) || [];
    // Expect 1 declaration match; >= 2 means another method calls it
    const isCalled = calls.length >= 2;
    const looksHelper = /^(?:helper|dfs|bfs|backtrack|recurse|compute|calc|check|partition|merge|remove)/i.test(name);
    const score = (isCalled ? 0 : 10) + (looksHelper ? 0 : 5) - idx * 0.01;
    return { name, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.name || '';
}

function buildJavaLeetCodeMain(solutionClass: string, stdinText: string, preferredMethod = ''): string {
  const javaStringItems = normalizeTestCaseLines(stdinText)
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

    private static Object buildList(String raw, int cyclePos) throws Exception {
        List<String> parts = raw == null ? List.of("10","20","30","40","50") : splitTopLevel(raw);
        Class<?> cls = Class.forName("ListNode");
        Constructor<?> ctor = cls.getConstructor(int.class);
        Field nextF = cls.getField("next");
        Object head = null, tail = null;
        List<Object> listNodes = new ArrayList<>();
        for (String p : parts) {
            if (p.isEmpty()) continue;
            Object node = ctor.newInstance(Integer.parseInt(p));
            listNodes.add(node);
            if (head == null) { head = node; tail = node; }
            else { nextF.set(tail, node); tail = node; }
        }
        if (tail != null && cyclePos >= 0 && cyclePos < listNodes.size()) {
            nextF.set(tail, listNodes.get(cyclePos));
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
        String preferred = ${JSON.stringify(preferredMethod)};
        Method target = null;
        if (!preferred.isEmpty()) {
            for (Method m : solCls.getDeclaredMethods()) {
                if (Modifier.isPublic(m.getModifiers()) && m.getName().equals(preferred)) { target = m; break; }
            }
        }
        if (target == null) {
            for (Method m : solCls.getDeclaredMethods()) {
                if (Modifier.isPublic(m.getModifiers())) { target = m; break; }
            }
        }
        if (target == null) {
            for (Method m : solCls.getDeclaredMethods()) { target = m; break; }
        }
        if (target == null) throw new RuntimeException("No method found in ${solutionClass}");
        target.setAccessible(true);

        Parameter[] params = target.getParameters();
        Object[] callArgs = new Object[params.length];
        List<Object> watchKv = new ArrayList<>();
        int extraCyclePos = -1;
        if (stdinLines.length > params.length) {
            try { extraCyclePos = Integer.parseInt(stdinLines[params.length].trim()); } catch (Exception ignored) {}
        }

        for (int i = 0; i < params.length; i++) {
            String raw = i < stdinLines.length ? stdinLines[i] : null;
            Class<?> pt = params[i].getType();
            String tn = pt.getSimpleName();
            if (tn.equals("TreeNode")) {
                Object t = buildTree(raw);
                callArgs[i] = t;
                watchKv.add("tree"); watchKv.add(t);
            } else if (tn.equals("ListNode")) {
                Object l = buildList(raw, i == 0 ? extraCyclePos : -1);
                callArgs[i] = l;
                watchKv.add("listHead"); watchKv.add(l);
            } else if (pt == char[].class) {
                List<String> parts = raw != null ? splitTopLevel(raw) : Arrays.asList("h", "e", "l", "l", "o");
                char[] ca = new char[parts.size()];
                for (int j = 0; j < parts.size(); j++) {
                    String s = parts.get(j).replaceAll("^\\"|\\"$|^'|'$", "");
                    ca[j] = s.isEmpty() ? 'a' : s.charAt(0);
                }
                callArgs[i] = ca;
                watchKv.add(params[i].getName()); watchKv.add(ca);
            } else if (pt == String[].class) {
                List<String> parts = raw != null ? splitTopLevel(raw) : Arrays.asList("2", "1", "+", "3", "*");
                String[] sa = new String[parts.size()];
                for (int j = 0; j < parts.size(); j++) {
                    sa[j] = parts.get(j).replaceAll("^\\"|\\"$", "");
                }
                callArgs[i] = sa;
                watchKv.add(params[i].getName()); watchKv.add(sa);
            } else if (pt == int[].class) {
                int[] a = parseIntArray(raw);
                callArgs[i] = a;
                watchKv.add(params[i].getName()); watchKv.add(a);
            } else if (pt == int[][].class) {
                int[][] m = new int[][]{{0,1},{0,2},{1,3},{2,3}};
                callArgs[i] = m;
                watchKv.add("grid"); watchKv.add(m);
            } else if (pt == String.class) {
                String s = raw != null ? raw.replaceAll("^\\"|\\"$", "") : "abcabcbb";
                callArgs[i] = s;
                watchKv.add(params[i].getName()); watchKv.add(s);
            } else if (pt == int.class || pt == Integer.class) {
                int v = raw != null ? Integer.parseInt(raw) : 9;
                callArgs[i] = v;
                watchKv.add(params[i].getName()); watchKv.add(v);
            } else if (pt == long.class || pt == Long.class) {
                long v = raw != null ? Long.parseLong(raw) : 9L;
                callArgs[i] = v;
                watchKv.add(params[i].getName()); watchKv.add(v);
            } else if (pt == double.class || pt == Double.class) {
                double v = raw != null ? Double.parseDouble(raw) : 0.0;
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
                watchKv.add(params[i].getName()); watchKv.add(list);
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
      await fs.writeFile(mainPath, buildJavaLeetCodeMain(className, stdin, detectJavaEntryMethodName(clean)), 'utf-8');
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
        ['-J-Xmx128m', '-parameters', '-cp', compileCp, '-d', classesDir, ...filesToCompile],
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
