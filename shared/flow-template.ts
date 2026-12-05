/**
 * Template references for flows. A reference looks like {{trigger.text}} or
 * {{nodes["Get price"].output.price | default("n/a")}}. Parsing is shared by the editor, the
 * validator and the worker. Nothing here evaluates code.
 */
export type PathSegment = string | number;

export interface ParsedReference {
  raw: string;
  path: PathSegment[];
  filters: Array<{ name: string; arg: string | null }>;
}

export const FILTER_NAMES = ['lower', 'upper', 'trim', 'default', 'length', 'json'] as const;
export const ROOTS = [
  'trigger',
  'nodes',
  'vars',
  'error',
  'inputs',
  'flow',
  'chat',
  'secrets',
] as const;

const REFERENCE = /\{\{([^{}]{1,400}?)\}\}/g;

/** Splits "a | b" on pipes that are not inside quotes. */
function splitPipes(text: string): string[] {
  const parts: string[] = [];
  let quote: string | null = null;
  let current = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '|') {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts.map((part) => part.trim());
}

export function parsePath(text: string): PathSegment[] | null {
  const path: PathSegment[] = [];
  let i = 0;
  const ident = /^[A-Za-z_][A-Za-z0-9_]*/;
  const first = ident.exec(text);
  if (!first) return null;
  path.push(first[0]);
  i = first[0].length;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '.') {
      const m = ident.exec(text.slice(i + 1));
      if (!m) return null;
      path.push(m[0]);
      i += 1 + m[0].length;
    } else if (ch === '[') {
      const rest = text.slice(i + 1);
      const quoted = /^(["'])((?:\\.|(?!\1).)*)\1\]/.exec(rest);
      if (quoted) {
        path.push((quoted[2] ?? '').replace(/\\(["'\\])/g, '$1'));
        i += 1 + quoted[0].length;
        continue;
      }
      const index = /^([0-9]{1,4})\]/.exec(rest);
      if (!index) return null;
      path.push(Number(index[1]));
      i += 1 + index[0].length;
    } else return null;
  }
  return path;
}

export function parseReference(inner: string): ParsedReference | null {
  const [head, ...rest] = splitPipes(inner);
  const path = parsePath(head ?? '');
  if (!path) return null;
  const filters: ParsedReference['filters'] = [];
  for (const piece of rest) {
    const m = /^([a-z]+)(?:\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)]*?))\s*\))?$/.exec(
      piece,
    );
    if (!m || !(FILTER_NAMES as readonly string[]).includes(m[1] ?? '')) return null;
    filters.push({ name: m[1] ?? '', arg: m[2] ?? m[3] ?? (m[4] === undefined ? null : m[4]) });
  }
  return { raw: inner, path, filters };
}

export interface TemplatePart {
  kind: 'text' | 'ref';
  text: string;
  ref?: ParsedReference | null;
}

export function splitTemplate(template: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let last = 0;
  for (const match of template.matchAll(REFERENCE)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ kind: 'text', text: template.slice(last, at) });
    parts.push({ kind: 'ref', text: match[0], ref: parseReference(match[1] ?? '') });
    last = at + match[0].length;
  }
  if (last < template.length) parts.push({ kind: 'text', text: template.slice(last) });
  return parts;
}

/** Names of nodes that a template points at. Entries that cannot be parsed are reported too. */
export function nodeReferences(template: string): { names: string[]; broken: string[] } {
  const names: string[] = [];
  const broken: string[] = [];
  for (const part of splitTemplate(template)) {
    if (part.kind !== 'ref') continue;
    if (!part.ref) broken.push(part.text);
    else if (part.ref.path[0] === 'nodes' && typeof part.ref.path[1] === 'string') {
      names.push(part.ref.path[1]);
    } else if (part.ref.path[0] === 'nodes') broken.push(part.text);
  }
  return { names, broken };
}

export const nameKey = (name: string): string => name.trim().toLowerCase();

/** The reference text for one value of one node, quoting names that need it. */
export function referenceFor(nodeName: string, field: string): string {
  const quoted = nodeName.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `{{nodes["${quoted}"].output.${field}}}`;
}

/** Rewrites every reference to a renamed node. Returns the new text and how many changed. */
export function renameInTemplate(
  template: string,
  from: string,
  to: string,
): { text: string; changed: number } {
  let changed = 0;
  const quote = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const text = template.replace(
    /\{\{(\s*nodes\s*\[\s*)(["'])((?:\\.|(?!\2).)*)\2(\s*\][^{}]*)\}\}/g,
    (whole: string, pre: string, _q: string, name: string, post: string) => {
      const plain = name.replace(/\\(["'\\])/g, '$1');
      if (nameKey(plain) !== nameKey(from)) return whole;
      changed += 1;
      return `{{${pre}"${quote(to)}"${post}}}`;
    },
  );
  return { text, changed };
}

/** Applies a text transform to every string inside a value, deeply. */
export function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = mapStrings(item, fn);
    return out;
  }
  return value;
}

export function collectStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, into);
  else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, into);
  }
  return into;
}
