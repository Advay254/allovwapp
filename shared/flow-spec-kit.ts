import {
  NO_RIGHT_OPERATORS,
  isGroup,
  type ConditionGroup,
  type Config,
  type FlowNodeType,
  type Handle,
} from './flow-model.js';

export interface Spec {
  type: FlowNodeType;
  group: 'Triggers' | 'Logic' | 'Actions';
  label: string;
  help: string;
  defaults: () => Config;
  outputs?: (config: Config) => Handle[];
  /** Plain sentences about what is missing. Empty when the step is complete. */
  check: (config: Config) => string[];
  summary: (config: Config) => string;
}

export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const OUT: Handle[] = [{ id: 'out', label: '' }];
export const clip = (text: string, n = 28): string =>
  text.length > n ? `${text.slice(0, n - 1)}...` : text;

export function groupProblems(root: unknown): string[] {
  const problems: string[] = [];
  const walk = (group: ConditionGroup): void => {
    if (!Array.isArray(group.items) || group.items.length === 0) {
      problems.push('has an empty condition group');
      return;
    }
    for (const item of group.items) {
      if (isGroup(item)) walk(item);
      else if (!str(item.left)) problems.push('has a condition with no value to check');
      else if (!NO_RIGHT_OPERATORS.includes(item.operator) && item.right === undefined) {
        problems.push('has a condition with nothing to compare against');
      }
    }
  };
  if (!root || typeof root !== 'object') return ['has no condition'];
  walk(root as ConditionGroup);
  return problems;
}
