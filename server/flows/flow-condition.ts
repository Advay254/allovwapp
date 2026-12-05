import {
  isGroup,
  NO_RIGHT_OPERATORS,
  wildcardMatch,
  type Condition,
  type ConditionGroup,
} from '@allov/shared';
import { render } from './flow-resolve.js';
import type { RunState } from './flow-types.js';

const num = (text: string): number | null => {
  const n = Number(text.trim());
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
};

function test(c: Condition, run: RunState): boolean {
  const left = render(c.left, run);
  const right = NO_RIGHT_OPERATORS.includes(c.operator) ? '' : render(c.right ?? '', run);
  const l = left.toLowerCase();
  const r = right.toLowerCase();
  let result: boolean;
  switch (c.operator) {
    case 'equals':
      result = l === r;
      break;
    case 'not_equals':
      result = l !== r;
      break;
    case 'contains':
      result = l.includes(r);
      break;
    case 'not_contains':
      result = !l.includes(r);
      break;
    case 'starts_with':
      result = l.startsWith(r);
      break;
    case 'ends_with':
      result = l.endsWith(r);
      break;
    case 'is_empty':
      result = left.trim() === '';
      break;
    case 'is_not_empty':
      result = left.trim() !== '';
      break;
    case 'greater_than': {
      const a = num(left);
      const b = num(right);
      result = a !== null && b !== null && a > b;
      break;
    }
    case 'less_than': {
      const a = num(left);
      const b = num(right);
      result = a !== null && b !== null && a < b;
      break;
    }
    case 'between': {
      const a = num(left);
      const lo = num(right);
      const hi = num(render(c.right2 ?? '', run));
      result = a !== null && lo !== null && hi !== null && a >= lo && a <= hi;
      break;
    }
    case 'in_list':
      result = right
        .split(/[,\n]/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean)
        .includes(l.trim());
      break;
    case 'matches':
      result = wildcardMatch(right, left);
      break;
    case 'is_true':
      result = ['true', '1', 'yes', 'y'].includes(l.trim());
      break;
    default:
      result = false;
  }
  return c.not ? !result : result;
}

export function evaluateGroup(group: ConditionGroup, run: RunState): boolean {
  const results = group.items.map((item) =>
    isGroup(item) ? evaluateGroup(item, run) : test(item, run),
  );
  const out = group.op === 'or' ? results.some(Boolean) : results.every(Boolean);
  return group.not ? !out : out;
}

/** Used by the Switch step: compares one value against one case. */
export function evaluateCase(
  value: string,
  c: { operator: string; value: string },
  run: RunState,
): boolean {
  return test({ left: value, operator: c.operator, right: c.value }, run);
}
