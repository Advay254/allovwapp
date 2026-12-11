/** Types of a flow graph and of the conditions inside it. Shared by the editor and the worker. */

export const FLOW_NODE_TYPES = [
  'trigger.message',
  'trigger.webhook',
  'trigger.schedule',
  'trigger.session_status',
  'trigger.status_received',
  'trigger.error',
  'trigger.called',
  'logic.if',
  'logic.switch',
  'logic.merge',
  'logic.filter',
  'logic.stop',
  'action.send',
  'action.react',
  'action.mark_read',
  'action.set_variable',
  'action.wait',
  'action.wait_reply',
  'action.http',
  'action.ai',
  'action.memory',
  'action.run_flow',
  'action.group',
  'action.tool',
] as const;
export type FlowNodeType = (typeof FLOW_NODE_TYPES)[number];

export type Config = Record<string, unknown>;
export interface Handle {
  id: string;
  label: string;
}
export interface FlowNode {
  id: string;
  type: FlowNodeType;
  name: string;
  position: { x: number; y: number };
  config: Config;
  retries?: number;
  retryWaitSeconds?: number;
  errorBranch?: boolean;
}
export interface FlowEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
}
export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface Condition {
  left: string;
  operator: string;
  right?: string;
  right2?: string;
  not?: boolean;
}
export interface ConditionGroup {
  op: 'and' | 'or';
  not?: boolean;
  items: Array<Condition | ConditionGroup>;
}
export const isGroup = (item: Condition | ConditionGroup): item is ConditionGroup =>
  'items' in item;

export const OPERATORS = [
  ['equals', 'equals'],
  ['not_equals', 'does not equal'],
  ['contains', 'contains'],
  ['not_contains', 'does not contain'],
  ['starts_with', 'starts with'],
  ['ends_with', 'ends with'],
  ['is_empty', 'is empty'],
  ['is_not_empty', 'is not empty'],
  ['greater_than', 'is greater than'],
  ['less_than', 'is less than'],
  ['between', 'is between'],
  ['in_list', 'is in list'],
  ['matches', 'matches pattern'],
  ['is_true', 'is true'],
] as const;
export const NO_RIGHT_OPERATORS = ['is_empty', 'is_not_empty', 'is_true'];

export const emptyGroup = (): ConditionGroup => ({
  op: 'and',
  items: [{ left: '{{trigger.text}}', operator: 'contains', right: '' }],
});
