import type { TraceResult } from '../types/trace';

interface RunRequest {
  id: number;
  code: string;
  stdin?: string;
  maxSteps?: number;
}

interface PyodideRuntime {
  runPython: (code: string) => string;
  globals: { set: (name: string, val: unknown) => void };
}

let pyodidePromise: Promise<PyodideRuntime> | null = null;

async function getPyodide(): Promise<PyodideRuntime> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      const pyodideUrl = 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/pyodide.mjs';
      const mod = await import(/* @vite-ignore */ pyodideUrl);
      const py = await mod.loadPyodide({
        indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/',
      });
      return py as PyodideRuntime;
    })();
  }
  return pyodidePromise;
}

const PYTHON_TRACER_HARNESS = `
import sys, json, io, types, inspect, math, heapq, re
from collections import Counter, defaultdict, deque
from typing import Any, Dict, List, Optional, Set, Tuple

class _StepLimitExceeded(Exception):
    pass

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

def _build_tree(vals):
    if not vals or vals[0] is None:
        return None
    root = TreeNode(vals[0])
    q = deque([root])
    i = 1
    while q and i < len(vals):
        cur = q.popleft()
        if i < len(vals) and vals[i] is not None:
            cur.left = TreeNode(vals[i])
            q.append(cur.left)
        i += 1
        if i < len(vals) and vals[i] is not None:
            cur.right = TreeNode(vals[i])
            q.append(cur.right)
        i += 1
    return root

def _build_list(vals, cycle_pos=-1):
    head = tail = None
    nodes = []
    for v in vals:
        node = ListNode(v)
        nodes.append(node)
        if head is None:
            head = tail = node
        else:
            tail.next = node
            tail = node
    if tail is not None and 0 <= cycle_pos < len(nodes):
        tail.next = nodes[cycle_pos]
    return head

def _split_top_level_assigns(line):
    parts = []
    bracket = brace = paren = 0
    quote = None
    start = 0
    for i, ch in enumerate(line):
        if quote:
            if ch == quote and (i == 0 or line[i - 1] != "\\\\"):
                quote = None
            continue
        if ch in ('"', "'"):
            quote = ch
            continue
        if ch == "[":
            bracket += 1
        elif ch == "]" and bracket > 0:
            bracket -= 1
        elif ch == "{":
            brace += 1
        elif ch == "}" and brace > 0:
            brace -= 1
        elif ch == "(":
            paren += 1
        elif ch == ")" and paren > 0:
            paren -= 1
        elif ch == "," and bracket == 0 and brace == 0 and paren == 0:
            rest = line[i + 1:].strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*\\s*=", rest):
                piece = line[start:i].strip()
                if piece:
                    parts.append(piece)
                start = i + 1
    tail = line[start:].strip()
    if tail:
        parts.append(tail)
    return parts

def _normalize_stdin_lines(stdin_text):
    out = []
    for raw_ln in (stdin_text or "").splitlines():
        ln = raw_ln.strip()
        if not ln:
            continue
        ln = re.sub(r"^Input\\s*:\\s*", "", ln, flags=re.I).strip()
        if not ln:
            continue
        chunks = _split_top_level_assigns(ln) if re.match(r"^[A-Za-z_][A-Za-z0-9_]*\\s*=", ln) else [ln]
        for ch in chunks:
            m = re.match(r"^[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*(.+)$", ch)
            cleaned = (m.group(1) if m else ch).strip()
            if cleaned:
                out.append(cleaned)
    return out

def _build_leetcode_args(method, stdin_text):
    sig = inspect.signature(method)
    stdin_lines = _normalize_stdin_lines(stdin_text)
    param_items = [(pname, param) for pname, param in sig.parameters.items() if pname != "self"]
    extra_cycle_pos = -1
    if len(stdin_lines) > len(param_items) and re.match(r"^-?\\d+$", stdin_lines[len(param_items)]):
        extra_cycle_pos = int(stdin_lines[len(param_items)])
    args = []
    watch = {}
    for pname, param in param_items:
        arg_idx = len(args)
        raw = stdin_lines[arg_idx] if arg_idx < len(stdin_lines) else None
        ann = str(param.annotation) if param.annotation is not inspect._empty else ""
        low = pname.lower()
        if "TreeNode" in ann or low in ("root", "tree", "p", "q"):
            vals = json.loads(raw) if raw else [3, 9, 20, None, None, 15, 7]
            obj = _build_tree(vals)
            args.append(obj)
            watch["tree" if "tree" not in watch else f"tree_{arg_idx}"] = obj
        elif "ListNode" in ann or low in ("head", "l1", "l2"):
            vals = json.loads(raw) if raw else [10, 20, 30, 40, 50]
            obj = _build_list(vals, extra_cycle_pos if arg_idx == 0 else -1)
            args.append(obj)
            watch["listHead" if "listHead" not in watch else f"list_{arg_idx}"] = obj
        elif "List[" in ann or "list[" in ann or "Sequence[" in ann or ann in ("list", "<class 'list'>"):
            val = json.loads(raw) if raw else [2, 7, 11, 15]
            args.append(val)
            watch[pname] = val
        elif ann in ("str", "<class 'str'>") or (not ann and low in ("s", "word", "text", "str")):
            val = json.loads(raw) if (raw and raw.startswith('"')) else (raw or "abcabcbb")
            args.append(val)
            watch[pname] = val
        elif ann in ("bool", "<class 'bool'>"):
            val = (raw.lower() == "true") if raw else False
            args.append(val)
            watch[pname] = val
        elif ann in ("float", "<class 'float'>"):
            val = float(raw) if raw else 0.0
            args.append(val)
            watch[pname] = val
        elif ann in ("int", "<class 'int'>") or (not ann and low in ("target", "k", "n", "val")):
            val = int(raw) if raw else (9 if "target" in low else 5)
            args.append(val)
            watch[pname] = val
        else:
            val = json.loads(raw) if raw else [2, 7, 11, 15]
            args.append(val)
            watch[pname] = val
    return args, watch

def _run_dsa_trace(user_code, stdin_text, max_steps):
    frames = []
    stdout_buf = io.StringIO()
    old_stdout = sys.stdout
    old_stdin = sys.stdin
    sys.stdout = stdout_buf
    sys.stdin = io.StringIO(stdin_text or "")

    extra_globals = {}

    def serialize_val(val, heap, id_map, counter):
        if val is None or isinstance(val, (bool, int, float, str)):
            if isinstance(val, float):
                if val != val:
                    return "NaN"
                if val == float("inf"):
                    return "Infinity"
                if val == float("-inf"):
                    return "-Infinity"
            return val
        if isinstance(val, (types.FunctionType, types.BuiltinFunctionType, types.MethodType, types.ModuleType, type)):
            return None
        if str(type(val)).startswith("<class 'typing."):
            return None

        oid = id(val)
        if oid not in id_map:
            counter[0] += 1
            id_map[oid] = f"py_{counter[0]}"
        hid = id_map[oid]
        if hid in heap:
            return {"ref": hid}

        if isinstance(val, deque):
            entry = {"kind": "array", "typeName": "deque", "items": []}
            heap[hid] = entry
            entry["items"] = [
                r for r in (serialize_val(x, heap, id_map, counter) for x in list(val)[:200])
                if r is not None
            ]
            return {"ref": hid}

        if isinstance(val, (list, tuple)):
            entry = {"kind": "array", "items": []}
            heap[hid] = entry
            entry["items"] = [
                r for r in (serialize_val(x, heap, id_map, counter) for x in list(val)[:200])
                if r is not None
            ]
            return {"ref": hid}

        if isinstance(val, set):
            entry = {"kind": "set", "items": [], "typeName": "set"}
            heap[hid] = entry
            entry["items"] = [
                r for r in (serialize_val(x, heap, id_map, counter) for x in list(val)[:100])
                if r is not None
            ]
            return {"ref": hid}

        if isinstance(val, dict):
            entry = {"kind": "map", "entries": [], "typeName": "dict"}
            heap[hid] = entry
            for k, v in list(val.items())[:100]:
                sv = serialize_val(v, heap, id_map, counter)
                if sv is not None:
                    entry["entries"].append([str(k), sv])
            return {"ref": hid}

        if hasattr(val, "__dict__") or hasattr(val, "__slots__"):
            entry = {"kind": "object", "typeName": type(val).__name__, "fields": {}}
            heap[hid] = entry
            items_kv = list(vars(val).items()) if hasattr(val, "__dict__") else [
                (slot, getattr(val, slot))
                for slot in (val.__slots__ if isinstance(val.__slots__, (list, tuple)) else [val.__slots__])
                if hasattr(val, slot)
            ]
            for k, v in items_kv[:40]:
                if k.startswith("__"):
                    continue
                sv = serialize_val(v, heap, id_map, counter)
                if sv is not None:
                    entry["fields"][k] = sv
            return {"ref": hid}

        raw_repr = repr(val)
        if " at 0x" in raw_repr and raw_repr.startswith("<") and raw_repr.endswith(">"):
            return f"<{type(val).__name__}>"
        return raw_repr

    def capture(frame, event_kind):
        if len(frames) >= max_steps:
            raise _StepLimitExceeded()

        heap = {}
        id_map = {}
        counter = [0]
        stack_out = []

        if extra_globals:
            g_locals = {}
            for k, v in extra_globals.items():
                sv = serialize_val(v, heap, id_map, counter)
                if sv is not None:
                    g_locals[k] = sv
            stack_out.append({"fn": "<leetcode_driver>", "locals": g_locals})

        f = frame
        chain = []
        while f is not None:
            if f.f_code.co_filename == "<user_code>":
                chain.append(f)
            f = f.f_back
        chain.reverse()

        for sf in chain:
            locals_out = {}
            for k, v in sf.f_locals.items():
                if k.startswith("__") or k == "self":
                    continue
                sv = serialize_val(v, heap, id_map, counter)
                if sv is not None:
                    locals_out[k] = sv
            stack_out.append({"fn": sf.f_code.co_name, "locals": locals_out})

        frames.append({
            "step": len(frames),
            "line": frame.f_lineno,
            "stdout": stdout_buf.getvalue()[:16384],
            "stack": stack_out,
            "heap": heap,
            "events": [{"kind": event_kind}] if event_kind else []
        })

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != "<user_code>":
            return None
        if event == "call":
            return tracer
        if event == "line":
            capture(frame, "assign")
            return tracer
        if event == "return":
            capture(frame, "return")
            return tracer
        return tracer

    truncated = None
    error_msg = None
    status = "ok"
    ns = {
        "__name__": "__main__",
        "TreeNode": TreeNode,
        "ListNode": ListNode,
        "Optional": Optional,
        "List": List,
        "Dict": Dict,
        "Tuple": Tuple,
        "Set": Set,
        "Any": Any,
        "deque": deque,
        "defaultdict": defaultdict,
        "Counter": Counter,
        "heapq": heapq,
        "math": math,
        "inf": math.inf,
    }

    try:
        compiled = compile(user_code, "<user_code>", "exec")
        sys.settrace(tracer)
        exec(compiled, ns, ns)
        sys.settrace(None)

        sol_cls = ns.get("Solution")
        if isinstance(sol_cls, type) and not any(
            sf.get("fn") not in ("<module>", "Solution", None)
            for fr in frames
            for sf in fr.get("stack", [])
        ):
            methods = [
                (name, fn)
                for name, fn in inspect.getmembers(sol_cls, predicate=inspect.isfunction)
                if not name.startswith("_")
            ]
            if methods:
                methods.sort(key=lambda pair: getattr(getattr(pair[1], "__code__", None), "co_firstlineno", 0))
                if len(methods) > 1:
                    called_self = set()
                    for name, _ in methods:
                        if f"self.{name}(" in user_code:
                            called_self.add(name)
                    def _py_entry_score(pair):
                        mname, _fn = pair
                        is_called = mname in called_self
                        looks_helper = any(mname.lower().startswith(p) for p in ("helper", "dfs", "bfs", "backtrack", "recurse", "compute", "calc", "check", "partition", "merge"))
                        return (1 if not is_called else 0, 1 if not looks_helper else 0)
                    mname, mfn = max(methods, key=_py_entry_score)
                else:
                    mname, mfn = methods[0]
                sol_inst = sol_cls()
                bound = getattr(sol_inst, mname)
                call_args, watch = _build_leetcode_args(mfn, stdin_text)
                extra_globals.update(watch)
                frames.clear()
                sys.settrace(tracer)
                result = bound(*call_args)
                sys.settrace(None)
                def _fmt_out(v):
                    if isinstance(v, ListNode):
                        vals, seen, cur = [], set(), v
                        while cur is not None and len(vals) < 50:
                            if id(cur) in seen:
                                vals.append("<cycle>")
                                break
                            seen.add(id(cur))
                            vals.append(cur.val)
                            cur = cur.next
                        return vals
                    if isinstance(v, TreeNode):
                        vals, q = [], deque([v])
                        while q and len(vals) < 64:
                            cur = q.popleft()
                            if cur is None:
                                vals.append(None)
                            else:
                                vals.append(cur.val)
                                q.append(cur.left)
                                q.append(cur.right)
                        while vals and vals[-1] is None:
                            vals.pop()
                        return vals
                    return v
                print("Output:", _fmt_out(result))
                if isinstance(result, (ListNode, TreeNode)):
                    extra_globals["result"] = result
                if frames:
                    if isinstance(result, (ListNode, TreeNode)):
                        last_f = frames[-1]
                        h2, im2, c2 = {}, {}, [0]
                        g2 = {}
                        for k2, v2 in extra_globals.items():
                            sv2 = serialize_val(v2, h2, im2, c2)
                            if sv2 is not None:
                                g2[k2] = sv2
                        last_f["heap"].update(h2)
                        if last_f["stack"] and last_f["stack"][0].get("fn") == "<leetcode_driver>":
                            last_f["stack"][0]["locals"] = g2
                    frames[-1]["stdout"] = stdout_buf.getvalue()[:16384]
    except _StepLimitExceeded:
        truncated = "MAX_STEPS"
    except Exception as exc:
        error_msg = f"{type(exc).__name__}: {exc}"
        if not frames:
            status = "error"
    finally:
        sys.settrace(None)
        sys.stdout = old_stdout
        sys.stdin = old_stdin

    return json.dumps({
        "language": "python",
        "status": status,
        "truncatedReason": truncated,
        "error": error_msg,
        "frames": frames
    })
`;

self.onmessage = async (event: MessageEvent<RunRequest>) => {
  const { id, code, stdin = '', maxSteps = 1200 } = event.data;
  try {
    const py = await getPyodide();
    py.globals.set('__dsa_user_code', code);
    py.globals.set('__dsa_stdin', stdin);
    py.globals.set('__dsa_max_steps', maxSteps);
    const jsonText = py.runPython(
      `${PYTHON_TRACER_HARNESS}\n_run_dsa_trace(__dsa_user_code, __dsa_stdin, __dsa_max_steps)`
    );
    const result = JSON.parse(jsonText) as TraceResult;
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({
      id,
      fallbackToServer: true,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
