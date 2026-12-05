import { ACTION_SPECS } from './flow-specs-actions.js';
import { LOGIC_SPECS } from './flow-specs-logic.js';
import { TRIGGER_SPECS } from './flow-specs-triggers.js';
import type { Spec } from './flow-spec-kit.js';
import type { FlowNode, FlowNodeType, Handle } from './flow-model.js';
import { OUT } from './flow-spec-kit.js';

export * from './flow-model.js';
export type { Spec } from './flow-spec-kit.js';

/** The catalogue of flow steps: one table shared by the editor, the API and the worker. */
export const FLOW_SPECS = { ...TRIGGER_SPECS, ...LOGIC_SPECS, ...ACTION_SPECS } as Record<
  FlowNodeType,
  Spec
>;

export const isTrigger = (type: string): boolean => type.startsWith('trigger.');

export function handlesOf(node: FlowNode): Handle[] {
  const base = FLOW_SPECS[node.type].outputs?.(node.config) ?? OUT;
  if (isTrigger(node.type) || !node.errorBranch) return base;
  return [...base, { id: 'error', label: 'On error' }];
}

export function defaultNameFor(type: FlowNodeType): string {
  return FLOW_SPECS[type].label;
}

/** Next free name: "Send message", "Send message 2", "Send message 3". Case blind. */
export function uniqueName(wanted: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const base = wanted.trim() || 'Step';
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base.replace(/ \d+$/, '')} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now()}`;
}

export function nameProblem(name: string): string | null {
  const t = name.trim();
  if (t.length < 1 || t.length > 60) return 'The name must be 1 to 60 characters.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(t)) return 'The name cannot contain control characters.';
  return null;
}
