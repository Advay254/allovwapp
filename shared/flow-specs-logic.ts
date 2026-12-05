import type { Spec } from './flow-spec-kit.js';
import { arr, groupProblems, str } from './flow-spec-kit.js';
import { emptyGroup } from './flow-model.js';
import type { ConditionGroup, FlowNodeType } from './flow-model.js';

export const LOGIC_SPECS: Partial<Record<FlowNodeType, Spec>> = {
  'logic.if': {
    type: 'logic.if',
    group: 'Logic',
    label: 'If',
    help: 'Splits the flow into a True path and a False path.',
    defaults: () => ({ root: emptyGroup() }),
    outputs: () => [
      { id: 'true', label: 'True' },
      { id: 'false', label: 'False' },
    ],
    check: (c) => groupProblems(c['root']),
    summary: (c) => {
      const items = (c['root'] as ConditionGroup | undefined)?.items ?? [];
      return `${items.length} condition(s)`;
    },
  },
  'logic.switch': {
    type: 'logic.switch',
    group: 'Logic',
    label: 'Switch',
    help: 'Sends the flow down one of several named paths.',
    defaults: () => ({
      value: '{{trigger.text}}',
      cases: [{ id: 'case1', label: 'Case 1', operator: 'equals', value: '' }],
    }),
    outputs: (c) => [
      ...arr<{ id: string; label: string }>(c['cases']).map((x) => ({ id: x.id, label: x.label })),
      { id: 'default', label: 'Default' },
    ],
    check: (c) => {
      const cases = arr<{ id?: string; label?: string }>(c['cases']);
      const problems: string[] = [];
      if (!str(c['value'])) problems.push('has no value to switch on');
      if (cases.length === 0) problems.push('has no cases');
      if (cases.some((x) => !str(x.label))) problems.push('has a case with no name');
      if (new Set(cases.map((x) => x.id)).size !== cases.length)
        problems.push('has repeated cases');
      return problems;
    },
    summary: (c) => `${arr(c['cases']).length} case(s) and a default`,
  },
  'logic.merge': {
    type: 'logic.merge',
    group: 'Logic',
    label: 'Merge',
    help: 'Waits for the paths that run, then continues once.',
    defaults: () => ({}),
    check: () => [],
    summary: () => 'joins paths',
  },
  'logic.filter': {
    type: 'logic.filter',
    group: 'Logic',
    label: 'Filter',
    help: 'Continues only when the condition is true. Otherwise the run ends quietly.',
    defaults: () => ({ root: emptyGroup() }),
    check: (c) => groupProblems(c['root']),
    summary: () => 'continue if true',
  },
  'logic.stop': {
    type: 'logic.stop',
    group: 'Logic',
    label: 'Stop',
    help: 'Ends the run with success, or with a failure message you choose.',
    defaults: () => ({ outcome: 'success', message: '', returns: [] }),
    outputs: () => [],
    check: (c) =>
      str(c['outcome']) === 'failure' && !str(c['message']) ? ['needs a failure message'] : [],
    summary: (c) => (str(c['outcome']) === 'failure' ? 'ends with a failure' : 'ends with success'),
  },
};
