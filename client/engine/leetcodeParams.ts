import type { SupportedLanguage } from '../types/trace';

export interface LeetCodeParamSpec {
  name: string;
  typeLabel: string;
  defaultValue: string;
}

function stripComments(code: string, lang: SupportedLanguage): string {
  if (lang === 'python') {
    return code.replace(/#.*/g, '');
  }
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
}

function splitTopLevelCommas(raw: string): string[] {
  const parts: string[] = [];
  let angle = 0;
  let paren = 0;
  let bracket = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote && raw[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '<') angle++;
    else if (ch === '>' && angle > 0) angle--;
    else if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    else if (ch === ',' && angle === 0 && paren === 0 && bracket === 0) {
      const slice = raw.slice(start, i).trim();
      if (slice) parts.push(slice);
      start = i + 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function inferDefaultValue(name: string, typeHint: string): string {
  const lowName = name.toLowerCase();
  const lowType = typeHint.toLowerCase();

  if (lowType.includes('treenode') || lowName === 'root' || lowName === 'tree' || lowName === 'p' || lowName === 'q') {
    return '[3,9,20,null,null,15,7]';
  }
  if (lowType.includes('listnode') || lowName === 'head' || lowName === 'l1' || lowName === 'l2') {
    return '[10,20,30,40,50]';
  }
  if (lowType.includes('char[][]') || lowType.includes('vector<vector<char>>')) {
    return '[["1","1","0"],["1","0","0"],["0","0","1"]]';
  }
  if (lowType.includes('[][]') || lowType.includes('vector<vector<') || lowType.includes('list[list[')) {
    return '[[0,1],[0,2],[1,3],[2,3]]';
  }
  if (lowType.includes('vector<string>') || lowType.includes('string[]') || lowType.includes('list[str]')) {
    return lowName === 'tokens' ? '["2","1","+","3","*"]' : '["flower","flow","flight"]';
  }
  if (lowType.includes('char[]') || lowType.includes('vector<char>')) {
    return '["h","e","l","l","o"]';
  }
  if (
    lowType.includes('vector<') ||
    lowType.includes('int[]') ||
    lowType.includes('list[') ||
    lowName === 'nums' ||
    lowName === 'arr' ||
    lowName === 'height' ||
    lowName === 'temperatures' ||
    lowName === 'prices' ||
    lowName === 'tokens'
  ) {
    if (lowName === 'temperatures') return '[73,74,75,71,69,72,76,73]';
    if (lowName === 'height') return '[1,8,6,2,5,4,8,3,7]';
    if (lowName === 'tokens') return '["2","1","+","3","*"]';
    return '[2,7,11,15]';
  }
  if (
    lowType === 'string' ||
    lowType === 'std::string' ||
    lowType === 'str' ||
    lowName === 's' ||
    lowName === 't' ||
    lowName === 'word' ||
    lowName === 'text' ||
    lowName === 'str'
  ) {
    if (lowName === 's') return 'ab#c';
    if (lowName === 't') return 'ad#c';
    return 'abcabcbb';
  }
  if (lowType === 'bool' || lowType === 'boolean') return 'false';
  if (lowType === 'double' || lowType === 'float') return '0.0';
  if (lowType.includes('int') || lowType.includes('long') || lowName === 'target' || lowName === 'k' || lowName === 'n') {
    return lowName === 'target' ? '9' : '5';
  }
  return '[2,7,11,15]';
}

function pickEntryMethod<T extends { name: string }>(methods: T[], cleanCode: string, callPrefix = ''): T | null {
  if (methods.length === 0) return null;
  if (methods.length === 1) return methods[0];
  const scored = methods.map((m, idx) => {
    const esc = m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const callRegex = callPrefix
      ? new RegExp(`${callPrefix.replace('.', '\\.')}${esc}\\s*\\(`)
      : new RegExp(`\\b${esc}\\s*\\(`, 'g');
    const matches = cleanCode.match(callRegex) || [];
    const isCalled = callPrefix ? matches.length >= 1 : matches.length >= 2;
    const looksHelper = /^(?:helper|dfs|bfs|backtrack|recurse|compute|calc|check|partition|merge|remove)/i.test(m.name);
    const score = (isCalled ? 0 : 10) + (looksHelper ? 0 : 5) - idx * 0.01;
    return { m, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.m ?? methods[0];
}

export function parseLeetCodeParams(code: string, language: SupportedLanguage): LeetCodeParamSpec[] {
  const clean = stripComments(code, language);
  if (!clean.trim()) return [];

  if (language === 'cpp' || language === 'java') {
    if (/\b(?:int|public\s+static\s+void)\s+main\s*\(/.test(clean)) return [];
    const solIdx = clean.search(/\bclass\s+Solution\b/);
    if (solIdx === -1) return [];
    const slice = clean.slice(solIdx);
    const sigRe = /(?:public\s+)?([A-Za-z_][A-Za-z0-9_:<>\[\]\s*&]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/g;
    const methods: Array<{ name: string; paramsRaw: string }> = [];
    let match: RegExpExecArray | null;
    while ((match = sigRe.exec(slice)) !== null) {
      const name = match[2];
      if (name === 'Solution' || name === 'if' || name === 'while' || name === 'for' || name === 'switch') continue;
      methods.push({ name, paramsRaw: match[3] });
    }
    const entry = pickEntryMethod(methods, clean);
    if (!entry || !entry.paramsRaw.trim()) return [];
    return splitTopLevelCommas(entry.paramsRaw).map((rawParam, idx) => {
      const cleaned = rawParam.replace(/\bconst\b/g, '').replace(/[&]/g, ' ').replace(/\s+/g, ' ').trim();
      const parts = cleaned.split(' ');
      const name = parts.length > 1 ? parts[parts.length - 1] : `arg${idx}`;
      const typeLabel = parts.length > 1 ? parts.slice(0, -1).join(' ') : cleaned;
      return {
        name,
        typeLabel,
        defaultValue: inferDefaultValue(name, typeLabel),
      };
    });
  }

  if (language === 'python') {
    const solMatch = clean.match(/\bclass\s+Solution\b[\s\S]*/);
    if (!solMatch) return [];
    const afterSol = solMatch[0];
    // Bail out if Solution is instantiated/called in user code
    if (/\bSolution\s*\(/.test(clean)) return [];
    const defRe = /^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/gm;
    const methods: Array<{ name: string; paramsRaw: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = defRe.exec(afterSol)) !== null) {
      if (!m[1].startsWith('_')) {
        methods.push({ name: m[1], paramsRaw: m[2] });
      }
    }
    const entry = pickEntryMethod(methods, clean, 'self.');
    if (!entry) return [];
    return splitTopLevelCommas(entry.paramsRaw)
      .map((p) => p.trim())
      .filter((p) => p !== 'self')
      .map((rawParam) => {
        const noDefault = rawParam.split('=')[0].trim();
        const colonIdx = noDefault.indexOf(':');
        const name = (colonIdx >= 0 ? noDefault.slice(0, colonIdx) : noDefault).trim();
        const typeLabel = colonIdx >= 0 ? noDefault.slice(colonIdx + 1).trim() : '';
        return {
          name,
          typeLabel,
          defaultValue: inferDefaultValue(name, typeLabel),
        };
      });
  }

  if (language === 'javascript') {
    const lines = clean.split('\n');
    const hasTopLevelCall = lines.some(
      (ln) =>
        /^[A-Za-z_$][A-Za-z0-9_$]*\s*\(/.test(ln.trim()) ||
        /^(?:console|new\s+Solution)\b/.test(ln.trim())
    );
    if (hasTopLevelCall) return [];

    const candidates: Array<{ name: string; paramsRaw: string }> = [];
    const solIdx = clean.search(/\bclass\s+Solution\b/);
    if (solIdx !== -1) {
      const afterSol = clean.slice(solIdx);
      const clsMethodRe = /^\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)\s*\{/gm;
      let cm: RegExpExecArray | null;
      while ((cm = clsMethodRe.exec(afterSol)) !== null) {
        if (!['constructor', 'if', 'while', 'for', 'switch', 'catch'].includes(cm[1])) {
          candidates.push({ name: cm[1], paramsRaw: cm[2] });
        }
      }
    }
    const fnRe = /\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = fnRe.exec(clean)) !== null) {
      if (m[1] !== 'TreeNode' && m[1] !== 'ListNode') {
        candidates.push({ name: m[1], paramsRaw: m[2] });
      }
    }
    const varFnRe = /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:function\s*)?\(([^)]*)\)\s*(?:=>|\{)/g;
    while ((m = varFnRe.exec(clean)) !== null) {
      candidates.push({ name: m[1], paramsRaw: m[2] });
    }
    const entry = pickEntryMethod(candidates, clean);
    if (!entry || !entry.paramsRaw.trim()) return [];
    return splitTopLevelCommas(entry.paramsRaw).map((rawParam) => {
      const name = rawParam.split('=')[0].trim();
      return {
        name,
        typeLabel: 'any',
        defaultValue: inferDefaultValue(name, ''),
      };
    });
  }

  return [];
}

/**
 * High-confidence language guess used only to warn when pasted code
 * clearly does not match the currently selected Language dropdown.
 */
export function detectLikelyLanguage(code: string): SupportedLanguage | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  const clean = trimmed.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');

  const scores: Record<SupportedLanguage, number> = {
    java: 0,
    cpp: 0,
    python: 0,
    c: 0,
    javascript: 0,
  };

  // Java signals
  if (/\bpublic\s+(?:class|static|ListNode|TreeNode|int|long|double|boolean|String|List<|void)\b/.test(clean)) scores.java += 3;
  if (/\bSystem\.out\.print/.test(clean) || /\bimport\s+java\./.test(clean)) scores.java += 4;
  if (/\bnew\s+(?:ArrayList|LinkedList|HashMap|HashSet|PriorityQueue|ArrayDeque|Stack)\b/.test(clean)) scores.java += 3;
  if (/\b(?:ArrayList|HashMap|HashSet|ListNode|TreeNode)\s+\w+\s*=/.test(clean) && !/\b(?:ListNode|TreeNode)\s*\*/.test(clean)) scores.java += 2;
  if (/\bnull\b/.test(clean) && !/\bnullptr\b/.test(clean) && /\b(?:int|boolean|String|ListNode|TreeNode)\b/.test(clean)) scores.java += 2;

  // C++ signals
  if (/#include\s*<(?:iostream|vector|unordered_map|unordered_set|queue|stack|deque|algorithm|bits\/stdc\+\+\.h)>/.test(clean)) scores.cpp += 4;
  if (/\bstd::|using\s+namespace\s+std\b|\bcout\s*<</.test(clean)) scores.cpp += 4;
  if (/\b(?:vector|unordered_map|unordered_set|priority_queue|deque|stack)\s*</.test(clean)) scores.cpp += 3;
  if (/\bnullptr\b|\b(?:ListNode|TreeNode)\s*\*|->\s*(?:val|next|left|right)\b/.test(clean)) scores.cpp += 3;
  if (/^\s*public:/m.test(clean)) scores.cpp += 2;

  // Python signals
  if (/^\s*def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/m.test(trimmed)) scores.python += 4;
  if (/^\s*class\s+Solution\s*:/m.test(trimmed) || /^\s*(?:from\s+\S+\s+import|elif\s+)/m.test(trimmed)) scores.python += 4;
  if (/\b(?:None|True|False)\b/.test(trimmed) && /:$/m.test(trimmed)) scores.python += 2;

  // C signals (avoid conflicting with C++ when C++ headers exist)
  if (/#include\s*<stdio\.h>|#include\s*<stdlib\.h>/.test(clean) && scores.cpp === 0) scores.c += 4;
  if (/\bprintf\s*\(|\bmalloc\s*\(|\bstruct\s+Node\b/.test(clean) && scores.cpp === 0) scores.c += 2;

  // JavaScript signals
  if (/^\s*(?:var|const|let)\s+[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*(?:function\s*\(|\([^)]*\)\s*=>)/m.test(clean)) scores.javascript += 4;
  if (/\bconsole\.log\s*\(/.test(clean) || /\bfunction\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\(/.test(clean)) scores.javascript += 3;

  const ranked = (Object.entries(scores) as Array<[SupportedLanguage, number]>)
    .filter(([, s]) => s >= 3)
    .sort((a, b) => b[1] - a[1]);

  if (ranked.length === 0) return null;
  if (ranked.length >= 2 && ranked[0][1] === ranked[1][1]) return null;
  return ranked[0][0];
}
