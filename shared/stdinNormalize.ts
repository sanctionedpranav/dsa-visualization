function splitTopLevelAssignments(line: string): string[] {
  const parts: string[] = [];
  let bracket = 0;
  let brace = 0;
  let paren = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    else if (ch === '{') brace++;
    else if (ch === '}' && brace > 0) brace--;
    else if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === ',' && bracket === 0 && brace === 0 && paren === 0) {
      const rest = line.slice(i + 1).trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(rest)) {
        const piece = line.slice(start, i).trim();
        if (piece) parts.push(piece);
        start = i + 1;
      }
    }
  }
  const tail = line.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Normalizes multi-line stdin or copy-pasted LeetCode test cases like
 * `Input: head = [3,2,0,-4], pos = 1` or `[3,2,0,-4]\n1` into argument lines.
 */
export function normalizeTestCaseLines(rawText: string): string[] {
  const out: string[] = [];
  for (const rawLine of (rawText || '').split(/\r?\n/)) {
    let ln = rawLine.trim();
    if (!ln) continue;
    ln = ln.replace(/^Input\s*:\s*/i, '').trim();
    if (!ln) continue;

    const chunks = /^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(ln)
      ? splitTopLevelAssignments(ln)
      : [ln];

    for (const chunk of chunks) {
      const assignMatch = chunk.match(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+)$/);
      const cleaned = (assignMatch ? assignMatch[1] : chunk).trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

