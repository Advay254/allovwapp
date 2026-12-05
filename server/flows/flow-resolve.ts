import {
  nameKey,
  parsePath,
  splitTemplate,
  type ParsedReference,
  type PathSegment,
} from '@allov/shared';
import type { RunState } from './flow-types.js';

const MAX_SUBSTITUTION = 16_384;

function walk(value: unknown, path: PathSegment[]): unknown {
  let current = value;
  for (const segment of path) {
    if (current === null || current === undefined) return undefined;
    if (typeof segment === 'number') {
      current = Array.isArray(current) ? current[segment] : undefined;
    } else if (typeof current === 'object' && !Array.isArray(current)) {
      if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') {
        return undefined;
      }
      current = Object.prototype.hasOwnProperty.call(current, segment)
        ? (current as Record<string, unknown>)[segment]
        : undefined;
    } else return undefined;
  }
  return current;
}

export function stringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.slice(0, MAX_SUBSTITUTION);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value).slice(0, MAX_SUBSTITUTION);
  } catch {
    return '';
  }
}

function lookup(run: RunState, path: PathSegment[]): unknown {
  const [root, ...rest] = path;
  switch (root) {
    case 'trigger':
      return walk(run.trigger.data, rest);
    case 'vars':
      return walk(run.vars, rest);
    case 'error':
      return walk(run.error, rest);
    case 'inputs':
      return walk(run.inputs, rest);
    case 'flow':
      return walk({ id: run.flowId, name: run.flowName, runId: run.runId }, rest);
    case 'chat':
      return walk({ id: run.trigger.chatId, sessionId: run.trigger.sessionId }, rest);
    case 'secrets':
      return typeof rest[0] === 'string'
        ? Object.prototype.hasOwnProperty.call(run.services.secrets, rest[0])
          ? run.services.secrets[rest[0]]
          : undefined
        : undefined;
    case 'nodes': {
      const [name, ...tail] = rest;
      if (typeof name !== 'string') return undefined;
      const entry = run.outputs.get(nameKey(name));
      if (!entry) return undefined;
      // {{nodes["X"].output.y}} and the short form {{nodes["X"].y}} both work.
      if (tail[0] === 'output') return walk(entry.output, tail.slice(1));
      return walk(entry.output, tail);
    }
    default:
      return undefined;
  }
}

function applyFilters(value: unknown, ref: ParsedReference): unknown {
  let current = value;
  for (const { name, arg } of ref.filters) {
    switch (name) {
      case 'lower':
        current = stringify(current).toLowerCase();
        break;
      case 'upper':
        current = stringify(current).toUpperCase();
        break;
      case 'trim':
        current = stringify(current).trim();
        break;
      case 'default':
        if (current === undefined || current === null || current === '') current = arg ?? '';
        break;
      case 'length':
        current = Array.isArray(current) ? current.length : stringify(current).length;
        break;
      case 'json':
        current = stringify(current);
        break;
    }
  }
  return current;
}

/** The raw value of a reference, for steps that need a number or an object, not text. */
export function evaluateReference(ref: ParsedReference, run: RunState): unknown {
  return applyFilters(lookup(run, ref.path), ref);
}

/** Text with every {{reference}} replaced. A reference with no value becomes empty text. */
export function render(template: string, run: RunState): string {
  let out = '';
  for (const part of splitTemplate(template)) {
    if (part.kind === 'text') out += part.text;
    else if (part.ref) out += stringify(evaluateReference(part.ref, run));
  }
  return out;
}

/** Like render, but a template that is one single reference keeps the value's own type. */
export function renderValue(template: string, run: RunState): unknown {
  const parts = splitTemplate(template.trim());
  if (parts.length === 1 && parts[0]?.kind === 'ref' && parts[0].ref) {
    return evaluateReference(parts[0].ref, run);
  }
  return render(template, run);
}

export function renderDeep(value: unknown, run: RunState): unknown {
  if (typeof value === 'string') return render(value, run);
  if (Array.isArray(value)) return value.map((item) => renderDeep(item, run));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = renderDeep(item, run);
    return out;
  }
  return value;
}

/** Removes every secret value from text or from a structure before it is stored or logged. */
export function redactSecrets<T>(value: T, secrets: Record<string, string>): T {
  const values = Object.values(secrets).filter((s) => s.length >= 4);
  if (values.length === 0) return value;
  const scrub = (v: unknown): unknown => {
    if (typeof v === 'string') return values.reduce((t, s) => t.split(s).join('***'), v);
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
    }
    return v;
  };
  return scrub(value) as T;
}

export { parsePath };
