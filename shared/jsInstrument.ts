import * as acorn from 'acorn';
import { generate } from 'astring';
import type { HeapEntry, StackFrame, TraceFrame, TraceResult, TraceValue } from './contracts';
import { normalizeTestCaseLines } from './stdinNormalize';

const DEFAULT_MAX_STEPS = 1200;

export type JsRunnerFn = (...args: unknown[]) => unknown;
export type JsCompileFn = (paramNames: string[], bodySource: string) => JsRunnerFn;

interface AstNode {
  type: string;
  loc?: { start: { line: number; column: number }; end: { line: number; column: number } };
  [key: string]: unknown;
}

function collectPatternNames(pattern: AstNode | null | undefined, out: Set<string>): void {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      out.add(String(pattern.name));
      break;
    case 'AssignmentPattern':
      collectPatternNames(pattern.left as AstNode, out);
      break;
    case 'RestElement':
      collectPatternNames(pattern.argument as AstNode, out);
      break;
    case 'ArrayPattern':
      for (const elem of (pattern.elements as Array<AstNode | null>) || []) {
        if (elem) collectPatternNames(elem, out);
      }
      break;
    case 'ObjectPattern':
      for (const prop of (pattern.properties as AstNode[]) || []) {
        if (prop.type === 'RestElement') {
          collectPatternNames(prop.argument as AstNode, out);
        } else {
          collectPatternNames(prop.value as AstNode, out);
        }
      }
      break;
  }
}

function collectDeclaredNamesInStatements(stmts: AstNode[], out: Set<string>): void {
  for (const s of stmts) {
    if (!s) continue;
    if (s.type === 'VariableDeclaration') {
      for (const decl of (s.declarations as AstNode[]) || []) {
        collectPatternNames(decl.id as AstNode, out);
      }
    } else if (s.type === 'FunctionDeclaration' && s.id) {
      out.add(String((s.id as AstNode).name));
    } else if (s.type === 'ClassDeclaration' && s.id) {
      out.add(String((s.id as AstNode).name));
    }
  }
}

function makeSnapshotArrow(names: string[]): AstNode {
  // Use a block with try/catch per variable to stay safe against TDZ before `let`/`const` init.
  const bodyStmts: AstNode[] = [
    {
      type: 'VariableDeclaration',
      kind: 'const',
      declarations: [
        {
          type: 'VariableDeclarator',
          id: { type: 'Identifier', name: '__s' },
          init: { type: 'ObjectExpression', properties: [] },
        },
      ],
    },
  ];
  for (const name of names) {
    if (name.startsWith('__')) continue;
    bodyStmts.push({
      type: 'TryStatement',
      block: {
        type: 'BlockStatement',
        body: [
          {
            type: 'ExpressionStatement',
            expression: {
              type: 'AssignmentExpression',
              operator: '=',
              left: {
                type: 'MemberExpression',
                computed: true,
                object: { type: 'Identifier', name: '__s' },
                property: { type: 'Literal', value: name },
              },
              right: { type: 'Identifier', name },
            },
          },
        ],
      },
      handler: {
        type: 'CatchClause',
        param: null,
        body: { type: 'BlockStatement', body: [] },
      },
      finalizer: null,
    });
  }
  bodyStmts.push({
    type: 'ReturnStatement',
    argument: { type: 'Identifier', name: '__s' },
  });
  return {
    type: 'ArrowFunctionExpression',
    id: null,
    params: [],
    body: { type: 'BlockStatement', body: bodyStmts },
    generator: false,
    async: false,
    expression: false,
  };
}

function makeTraceCall(line: number, names: string[]): AstNode {
  return {
    type: 'ExpressionStatement',
    expression: {
      type: 'CallExpression',
      callee: { type: 'Identifier', name: '__trace' },
      arguments: [{ type: 'Literal', value: line }, makeSnapshotArrow(names)],
      optional: false,
    },
  };
}

function makeEnterCall(fnName: string, names: string[]): AstNode {
  return {
    type: 'ExpressionStatement',
    expression: {
      type: 'CallExpression',
      callee: { type: 'Identifier', name: '__enter' },
      arguments: [{ type: 'Literal', value: fnName }, makeSnapshotArrow(names)],
      optional: false,
    },
  };
}

function makeExitCall(): AstNode {
  return {
    type: 'ExpressionStatement',
    expression: {
      type: 'CallExpression',
      callee: { type: 'Identifier', name: '__exit' },
      arguments: [],
      optional: false,
    },
  };
}

function ensureBlock(stmt: AstNode | null | undefined): AstNode {
  if (!stmt) return { type: 'BlockStatement', body: [] };
  if (stmt.type === 'BlockStatement') return stmt;
  return { type: 'BlockStatement', body: [stmt], loc: stmt.loc };
}

function instrumentBlock(
  stmts: AstNode[],
  inheritedNames: Set<string>,
  currentFnName: string
): AstNode[] {
  const scopeNames = new Set(inheritedNames);
  collectDeclaredNamesInStatements(stmts, scopeNames);
  const nameList = Array.from(scopeNames).filter((n) => !n.startsWith('__'));
  const result: AstNode[] = [];

  for (const stmt of stmts) {
    if (!stmt) continue;
    const line = stmt.loc?.start.line ?? 1;

    if (
      stmt.type === 'FunctionDeclaration' ||
      stmt.type === 'ClassDeclaration'
    ) {
      instrumentNode(stmt, scopeNames, currentFnName);
      result.push(stmt);
      continue;
    }

    if (stmt.type === 'IfStatement') {
      result.push(makeTraceCall(line, nameList));
      stmt.consequent = instrumentStatementAsBlock(stmt.consequent as AstNode, scopeNames, currentFnName);
      if (stmt.alternate) {
        if ((stmt.alternate as AstNode).type === 'IfStatement') {
          stmt.alternate = {
            type: 'BlockStatement',
            body: instrumentBlock([stmt.alternate as AstNode], scopeNames, currentFnName),
          };
        } else {
          stmt.alternate = instrumentStatementAsBlock(stmt.alternate as AstNode, scopeNames, currentFnName);
        }
      }
      result.push(stmt);
      continue;
    }

    if (
      stmt.type === 'ForStatement' ||
      stmt.type === 'WhileStatement' ||
      stmt.type === 'DoWhileStatement' ||
      stmt.type === 'ForOfStatement' ||
      stmt.type === 'ForInStatement'
    ) {
      const loopScope = new Set(scopeNames);
      if (stmt.init && (stmt.init as AstNode).type === 'VariableDeclaration') {
        for (const decl of ((stmt.init as AstNode).declarations as AstNode[]) || []) {
          collectPatternNames(decl.id as AstNode, loopScope);
        }
      }
      if (stmt.left && (stmt.left as AstNode).type === 'VariableDeclaration') {
        for (const decl of ((stmt.left as AstNode).declarations as AstNode[]) || []) {
          collectPatternNames(decl.id as AstNode, loopScope);
        }
      }
      const loopNames = Array.from(loopScope).filter((n) => !n.startsWith('__'));
      result.push(makeTraceCall(line, nameList));
      if (stmt.init) instrumentNodeExpressions(stmt.init, loopScope);
      if (stmt.test) instrumentNodeExpressions(stmt.test, loopScope);
      if (stmt.update) instrumentNodeExpressions(stmt.update, loopScope);
      if (stmt.left) instrumentNodeExpressions(stmt.left, loopScope);
      if (stmt.right) instrumentNodeExpressions(stmt.right, loopScope);
      const bodyBlock = ensureBlock(stmt.body as AstNode);
      const instrumentedBody = instrumentBlock(bodyBlock.body as AstNode[], loopScope, currentFnName);
      instrumentedBody.unshift(makeTraceCall(line, loopNames));
      bodyBlock.body = instrumentedBody;
      stmt.body = bodyBlock;
      result.push(stmt);
      continue;
    }

    if (stmt.type === 'TryStatement') {
      stmt.block = instrumentStatementAsBlock(stmt.block as AstNode, scopeNames, currentFnName);
      if (stmt.handler) {
        const handler = stmt.handler as AstNode;
        const catchScope = new Set(scopeNames);
        if (handler.param) collectPatternNames(handler.param as AstNode, catchScope);
        handler.body = instrumentStatementAsBlock(handler.body as AstNode, catchScope, currentFnName);
      }
      if (stmt.finalizer) {
        stmt.finalizer = instrumentStatementAsBlock(stmt.finalizer as AstNode, scopeNames, currentFnName);
      }
      result.push(stmt);
      continue;
    }

    if (stmt.type === 'BlockStatement') {
      stmt.body = instrumentBlock(stmt.body as AstNode[], scopeNames, currentFnName);
      result.push(stmt);
      continue;
    }

    if (stmt.type === 'ReturnStatement') {
      instrumentNodeExpressions(stmt, scopeNames);
      result.push(makeTraceCall(line, nameList));
      result.push(stmt);
      continue;
    }

    instrumentNodeExpressions(stmt, scopeNames);
    result.push(stmt);
    result.push(makeTraceCall(line, nameList));
  }

  return result;
}

function instrumentStatementAsBlock(
  stmt: AstNode,
  inheritedNames: Set<string>,
  currentFnName: string
): AstNode {
  const block = ensureBlock(stmt);
  block.body = instrumentBlock(block.body as AstNode[], inheritedNames, currentFnName);
  return block;
}

function wrapFunctionBody(fnNode: AstNode, fnName: string, outerNames: Set<string>): void {
  const fnScope = new Set(outerNames);
  for (const param of (fnNode.params as AstNode[]) || []) {
    collectPatternNames(param, fnScope);
  }
  const paramNames = new Set<string>();
  for (const param of (fnNode.params as AstNode[]) || []) {
    collectPatternNames(param, paramNames);
  }
  const paramList = Array.from(paramNames).filter((n) => !n.startsWith('__'));

  if (fnNode.expression) {
    fnNode.expression = false;
    fnNode.body = {
      type: 'BlockStatement',
      body: [{ type: 'ReturnStatement', argument: fnNode.body }],
    };
  }

  const bodyBlock = ensureBlock(fnNode.body as AstNode);
  const instrumentedBody = instrumentBlock(bodyBlock.body as AstNode[], fnScope, fnName);
  const entryLine = fnNode.loc?.start.line ?? 1;
  const allFnNames = Array.from(fnScope).filter((n) => !n.startsWith('__'));
  const innerBody =
    instrumentedBody.length > 0 ? instrumentedBody : [makeTraceCall(entryLine, allFnNames)];

  bodyBlock.body = [
    makeEnterCall(fnName, paramList),
    {
      type: 'TryStatement',
      block: {
        type: 'BlockStatement',
        body: innerBody,
      },
      handler: null,
      finalizer: {
        type: 'BlockStatement',
        body: [makeExitCall()],
      },
    },
  ];
  fnNode.body = bodyBlock;
}

function instrumentNode(node: AstNode, outerNames: Set<string>, parentFnName: string): void {
  if (!node || typeof node !== 'object') return;

  if (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  ) {
    const fnName =
      node.id && (node.id as AstNode).name
        ? String((node.id as AstNode).name)
        : parentFnName || 'anonymous';
    wrapFunctionBody(node, fnName, outerNames);
    return;
  }

  if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
    const classBody = node.body as AstNode;
    const className = node.id ? String((node.id as AstNode).name) : 'Class';
    for (const elem of (classBody?.body as AstNode[]) || []) {
      if (elem.type === 'MethodDefinition' && elem.value) {
        const keyName =
          elem.key && (elem.key as AstNode).name
            ? String((elem.key as AstNode).name)
            : 'method';
        wrapFunctionBody(elem.value as AstNode, `${className}.${keyName}`, outerNames);
      }
    }
  }
}

function instrumentNodeExpressions(node: unknown, outerNames: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) instrumentNodeExpressions(item, outerNames);
    return;
  }
  const ast = node as AstNode;
  if (
    ast.type === 'FunctionExpression' ||
    ast.type === 'ArrowFunctionExpression' ||
    ast.type === 'ClassExpression'
  ) {
    instrumentNode(ast, outerNames, 'callback');
    return;
  }
  for (const key of Object.keys(ast)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    instrumentNodeExpressions(ast[key], outerNames);
  }
}

export function instrumentJavaScript(code: string): string {
  const ast = acorn.parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'script',
    locations: true,
  }) as unknown as AstNode;

  const globalNames = new Set<string>();
  ast.body = instrumentBlock(ast.body as AstNode[], globalNames, '<module>');
  return generate(ast as unknown as acorn.Node);
}

class DefaultTreeNode {
  val: unknown;
  left: DefaultTreeNode | null;
  right: DefaultTreeNode | null;
  constructor(val: unknown = 0, left: DefaultTreeNode | null = null, right: DefaultTreeNode | null = null) {
    this.val = val;
    this.left = left;
    this.right = right;
  }
}

class DefaultListNode {
  val: unknown;
  next: DefaultListNode | null;
  constructor(val: unknown = 0, next: DefaultListNode | null = null) {
    this.val = val;
    this.next = next;
  }
}

function buildJsTree(vals: Array<number | null>): DefaultTreeNode | null {
  if (!vals.length || vals[0] === null) return null;
  const root = new DefaultTreeNode(vals[0]);
  const q: DefaultTreeNode[] = [root];
  let i = 1;
  while (q.length > 0 && i < vals.length) {
    const cur = q.shift()!;
    if (i < vals.length && vals[i] !== null) {
      cur.left = new DefaultTreeNode(vals[i]);
      q.push(cur.left);
    }
    i++;
    if (i < vals.length && vals[i] !== null) {
      cur.right = new DefaultTreeNode(vals[i]);
      q.push(cur.right);
    }
    i++;
  }
  return root;
}

function buildJsList(vals: number[], cyclePos = -1): DefaultListNode | null {
  let head: DefaultListNode | null = null;
  let tail: DefaultListNode | null = null;
  const nodes: DefaultListNode[] = [];
  for (const v of vals) {
    const node = new DefaultListNode(v);
    nodes.push(node);
    if (!head) {
      head = tail = node;
    } else {
      tail!.next = node;
      tail = node;
    }
  }
  if (tail && cyclePos >= 0 && cyclePos < nodes.length) {
    tail.next = nodes[cyclePos];
  }
  return head;
}

function collectJsCalledNames(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsCalledNames(item, out);
    return;
  }
  const ast = node as AstNode;
  if (ast.type === 'CallExpression') {
    const callee = ast.callee as AstNode | undefined;
    if (callee?.type === 'Identifier' && callee.name) out.add(String(callee.name));
    if (callee?.type === 'MemberExpression' && (callee.property as AstNode)?.name) {
      out.add(String((callee.property as AstNode).name));
    }
  }
  for (const key of Object.keys(ast)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    collectJsCalledNames(ast[key], out);
  }
}

function findJsLeetCodeTarget(code: string): { kind: 'fn' | 'solution'; name: string; params: string[] } | null {
  try {
    const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' }) as unknown as AstNode;
    const body = (ast.body as AstNode[]) || [];
    const hasTopLevelCall = body.some((s) => s.type === 'ExpressionStatement');
    if (hasTopLevelCall) return null;

    const calledNames = new Set<string>();
    collectJsCalledNames(body, calledNames);
    const candidates: Array<{ kind: 'fn' | 'solution'; name: string; params: string[]; idx: number }> = [];

    for (const s of body) {
      if (s.type === 'ClassDeclaration' && (s.id as AstNode)?.name === 'Solution') {
        const clsBody = (s.body as AstNode)?.body as AstNode[];
        const methods = clsBody?.filter((m) => m.type === 'MethodDefinition' && m.kind === 'method') || [];
        methods.forEach((method, idx) => {
          const mname = String((method.key as AstNode).name);
          const params = (((method.value as AstNode).params as AstNode[]) || [])
            .map((p) => (p.type === 'Identifier' ? String(p.name) : 'arg'))
            .filter(Boolean);
          candidates.push({ kind: 'solution', name: mname, params, idx });
        });
        break;
      }
      if (s.type === 'FunctionDeclaration' && s.id) {
        const fname = String((s.id as AstNode).name);
        if (fname === 'TreeNode' || fname === 'ListNode') continue;
        const params = ((s.params as AstNode[]) || []).map((p) =>
          p.type === 'Identifier' ? String(p.name) : 'arg'
        );
        candidates.push({ kind: 'fn', name: fname, params, idx: candidates.length });
      }
      if (s.type === 'VariableDeclaration') {
        for (const d of (s.declarations as AstNode[]) || []) {
          const init = d.init as AstNode | undefined;
          if (
            init &&
            (init.type === 'FunctionExpression' || init.type === 'ArrowFunctionExpression') &&
            (d.id as AstNode)?.type === 'Identifier'
          ) {
            const fname = String((d.id as AstNode).name);
            const params = ((init.params as AstNode[]) || []).map((p) =>
              p.type === 'Identifier' ? String(p.name) : 'arg'
            );
            candidates.push({ kind: 'fn', name: fname, params, idx: candidates.length });
          }
        }
      }
    }

    if (candidates.length === 0) return null;
    if (candidates.length === 1) {
      const { kind, name, params } = candidates[0];
      return { kind, name, params };
    }
    const score = (c: { name: string; idx: number }) => {
      const isCalled = calledNames.has(c.name) ? 0 : 10;
      const notHelper = /^(?:helper|dfs|bfs|backtrack|recurse|compute|calc|check|partition|merge|remove)/i.test(c.name)
        ? 0
        : 5;
      return isCalled + notHelper - c.idx * 0.01;
    };
    candidates.sort((a, b) => score(b) - score(a));
    const best = candidates[0];
    return { kind: best.kind, name: best.name, params: best.params };
  } catch {
    return null;
  }
}

const defaultCompileFn: JsCompileFn = (paramNames, bodySource) =>
  new Function(...paramNames, bodySource) as JsRunnerFn;

export function executeInstrumentedJS(
  code: string,
  stdin = '',
  maxSteps = DEFAULT_MAX_STEPS,
  compileFn: JsCompileFn = defaultCompileFn
): TraceResult {
  let instrumented = '';
  try {
    instrumented = instrumentJavaScript(code);
  } catch (err) {
    return {
      language: 'javascript',
      status: 'error',
      truncatedReason: null,
      error: err instanceof Error ? `SyntaxError: ${err.message}` : String(err),
      frames: [],
    };
  }

  const frames: TraceFrame[] = [];
  let stdout = '';
  let truncatedReason: 'MAX_STEPS' | 'TIMEOUT' | null = null;
  const rawCallStack: Array<{ fn: string; rawLocals: Record<string, unknown> }> = [
    { fn: '<module>', rawLocals: {} },
  ];

  const stdinLines = stdin.split(/\r?\n/);
  let stdinIndex = 0;

  const serializeHeapAndValue = (
    value: unknown,
    heap: Record<string, HeapEntry>,
    ids: WeakMap<object, string>,
    counter: { next: number }
  ): TraceValue => {
    if (value === null) return null;
    if (value === undefined) return { kind: 'undefined' };
    if (typeof value === 'number') {
      if (Number.isNaN(value)) return 'NaN';
      if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
      return value;
    }
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function') return `[fn ${value.name || 'anonymous'}]`;
    if (typeof value !== 'object') return String(value);

    const obj = value as object;
    let id = ids.get(obj);
    if (!id) {
      id = `obj_${++counter.next}`;
      ids.set(obj, id);
    }
    if (heap[id]) return { ref: id };

    if (Array.isArray(obj)) {
      const entry: HeapEntry = { kind: 'array', items: [] };
      heap[id] = entry;
      entry.items = obj.slice(0, 200).map((item) => serializeHeapAndValue(item, heap, ids, counter));
      return { ref: id };
    }

    if (obj instanceof Map) {
      const entry: HeapEntry = { kind: 'map', entries: [], typeName: 'Map' };
      heap[id] = entry;
      let count = 0;
      for (const [k, v] of obj.entries()) {
        if (count++ >= 100) break;
        entry.entries.push([String(k), serializeHeapAndValue(v, heap, ids, counter)]);
      }
      return { ref: id };
    }

    if (obj instanceof Set) {
      const entry: HeapEntry = { kind: 'set', items: [], typeName: 'Set' };
      heap[id] = entry;
      let count = 0;
      for (const item of obj.values()) {
        if (count++ >= 100) break;
        entry.items.push(serializeHeapAndValue(item, heap, ids, counter));
      }
      return { ref: id };
    }

    const typeName =
      obj.constructor && obj.constructor.name ? obj.constructor.name : 'Object';
    const fields: Record<string, TraceValue> = {};
    const entry: HeapEntry = { kind: 'object', typeName, fields };
    heap[id] = entry;
    const keys = Object.keys(obj as Record<string, unknown>).slice(0, 40);
    for (const k of keys) {
      fields[k] = serializeHeapAndValue(
        (obj as Record<string, unknown>)[k],
        heap,
        ids,
        counter
      );
    }
    return { ref: id };
  };

  const captureSnapshot = (
    line: number,
    scopeFn: () => Record<string, unknown>,
    events?: TraceFrame['events']
  ) => {
    if (frames.length >= maxSteps) {
      truncatedReason = 'MAX_STEPS';
      throw new Error('__DSA_MAX_STEPS__');
    }

    const rawScope = scopeFn();
    const ids = new WeakMap<object, string>();
    const counter = { next: 0 };
    const heap: Record<string, HeapEntry> = {};

    const activeIndex = rawCallStack.length - 1;
    rawCallStack[activeIndex] = { ...rawCallStack[activeIndex], rawLocals: rawScope };

    const clonedStack: StackFrame[] = rawCallStack.map((frame) => {
      const locals: Record<string, TraceValue> = {};
      for (const [k, v] of Object.entries(frame.rawLocals)) {
        if (typeof v === 'function') continue;
        locals[k] = serializeHeapAndValue(v, heap, ids, counter);
      }
      return { fn: frame.fn, locals };
    });

    frames.push({
      step: frames.length,
      line,
      stdout,
      stack: clonedStack,
      heap,
      events,
    });
  };

  const __trace = (line: number, scopeFn: () => Record<string, unknown>) => {
    captureSnapshot(line, scopeFn);
  };

  const __enter = (fnName: string, scopeFn: () => Record<string, unknown>) => {
    rawCallStack.push({ fn: fnName, rawLocals: scopeFn() });
  };

  const __exit = () => {
    if (rawCallStack.length > 1) rawCallStack.pop();
  };

  const fakeConsole = {
    log: (...args: unknown[]) => {
      if (stdout.length < 16384) {
        stdout += args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') + '\n';
      }
    },
    warn: (...args: unknown[]) => fakeConsole.log(...args),
    error: (...args: unknown[]) => fakeConsole.log(...args),
  };

  const readline = () => {
    if (stdinIndex >= stdinLines.length) return '';
    return stdinLines[stdinIndex++];
  };

  const hasUserTreeNode = /\bclass\s+TreeNode\b|\bfunction\s+TreeNode\b/.test(code);
  const hasUserListNode = /\bclass\s+ListNode\b|\bfunction\s+ListNode\b/.test(code);
  const lcTarget = findJsLeetCodeTarget(code);

  const lcHelperCode = lcTarget
    ? `\n;(() => {
        const __lines = ${JSON.stringify(normalizeTestCaseLines(stdin))};
        const __pLen = ${lcTarget.params.length};
        const __extraPos = __lines.length > __pLen && /^-?\\d+$/.test(__lines[__pLen]) ? Number(__lines[__pLen]) : -1;
        const __args = ${JSON.stringify(lcTarget.params)}.map((pname, idx) => {
          const raw = __lines[idx];
          const low = pname.toLowerCase();
          if (low === 'root' || low === 'tree' || low === 'p' || low === 'q') {
            const vals = raw ? JSON.parse(raw) : [3, 9, 20, null, null, 15, 7];
            return __buildTree(vals);
          }
          if (low === 'head' || low === 'l1' || low === 'l2') {
            const vals = raw ? JSON.parse(raw) : [10, 20, 30, 40, 50];
            return __buildList(vals, idx === 0 ? __extraPos : -1);
          }
          if (low === 's' || low === 'word' || low === 'str') {
            return raw ? (raw.startsWith('"') ? JSON.parse(raw) : raw) : 'abcabcbb';
          }
          if (low === 'target' || low === 'k' || low === 'n') {
            return raw ? Number(raw) : (low === 'target' ? 9 : 5);
          }
          return raw ? JSON.parse(raw) : [2, 7, 11, 15];
        });
        const __watch = {};
        ${JSON.stringify(lcTarget.params)}.forEach((pname, idx) => {
          const low = pname.toLowerCase();
          if (low === 'root' || low === 'tree') __watch['tree'] = __args[idx];
          else if (low === 'head') __watch['listHead'] = __args[idx];
          else __watch[pname] = __args[idx];
        });
        __rawRoot[0].rawLocals = __watch;
        const __out = ${
          lcTarget.kind === 'solution'
            ? `new Solution()[${JSON.stringify(lcTarget.name)}](...__args)`
            : `${lcTarget.name}(...__args)`
        };
        const __fmtOut = (v) => {
          if (v && typeof v === 'object' && 'val' in v && 'next' in v && !('left' in v)) {
            const vals = [], seen = new Set();
            let cur = v;
            while (cur && vals.length < 50) {
              if (seen.has(cur)) { vals.push('<cycle>'); break; }
              seen.add(cur);
              vals.push(cur.val);
              cur = cur.next;
            }
            return JSON.stringify(vals);
          }
          if (v && typeof v === 'object' && 'val' in v && ('left' in v || 'right' in v)) {
            const vals = [], q = [v];
            while (q.length && vals.length < 64) {
              const cur = q.shift();
              if (!cur) vals.push(null);
              else { vals.push(cur.val); q.push(cur.left ?? null); q.push(cur.right ?? null); }
            }
            while (vals.length && vals[vals.length - 1] === null) vals.pop();
            return JSON.stringify(vals);
          }
          if (v && typeof v === 'object') return JSON.stringify(v);
          return v;
        };
        if (__out && typeof __out === 'object' && ('next' in __out || 'left' in __out || 'right' in __out)) {
          __rawRoot[0].rawLocals = { result: __out, ...__watch };
        }
        console.log('Output:', __fmtOut(__out));
      })();`
    : '';

  try {
    const preludeBindings = `${hasUserTreeNode ? '' : 'const TreeNode = __DefaultTreeNode;\n'}${
      hasUserListNode ? '' : 'const ListNode = __DefaultListNode;\n'
    }`;
    const fn = compileFn(
      [
        '__trace',
        '__enter',
        '__exit',
        'console',
        'readline',
        '__DefaultTreeNode',
        '__DefaultListNode',
        '__buildTree',
        '__buildList',
        '__rawRoot',
      ],
      `"use strict";\n${preludeBindings}${instrumented}${lcHelperCode}`
    );
    fn(
      __trace,
      __enter,
      __exit,
      fakeConsole,
      readline,
      DefaultTreeNode,
      DefaultListNode,
      buildJsTree,
      buildJsList,
      rawCallStack
    );
    if (frames.length > 0) {
      frames[frames.length - 1].stdout = stdout;
    }
    return {
      language: 'javascript',
      status: 'ok',
      truncatedReason,
      frames,
    };
  } catch (err) {
    if (err instanceof Error && err.message === '__DSA_MAX_STEPS__') {
      return {
        language: 'javascript',
        status: 'ok',
        truncatedReason: 'MAX_STEPS',
        frames,
      };
    }
    const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const isTimeout =
      err instanceof Error && /Script execution timed out/i.test(err.message);
    if (isTimeout) {
      truncatedReason = 'TIMEOUT';
    }
    return {
      language: 'javascript',
      status: frames.length > 0 && !isTimeout ? 'ok' : 'error',
      truncatedReason,
      error: errMsg,
      frames,
    };
  }
}

