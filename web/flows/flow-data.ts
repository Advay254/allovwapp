import { referenceFor, type FlowGraph, type FlowNode, type FlowNodeType } from '@allov/shared';

export interface DataItem {
  /** The text inserted into a field. */
  insert: string;
  label: string;
  group: string;
}

const MESSAGE_FIELDS = [
  'text',
  'command',
  'args',
  'from',
  'fromName',
  'chatId',
  'isGroup',
  'type',
  'messageId',
  'timestamp',
  'mediaUrl',
];

const TRIGGER_FIELDS: Record<string, string[]> = {
  'trigger.message': MESSAGE_FIELDS,
  'trigger.webhook': ['body'],
  'trigger.schedule': ['scheduledFor', 'timezone'],
  'trigger.session_status': ['status', 'previousStatus', 'name', 'reason', 'sessionId'],
  'trigger.status_received': ['from', 'fromName', 'type', 'text', 'postedAt'],
  'trigger.error': ['workflow.name', 'run.id', 'node.name', 'error.message', 'error.code'],
  'trigger.called': [],
};

const OUTPUT_FIELDS: Partial<Record<FlowNodeType, string[]>> = {
  'logic.if': ['result'],
  'logic.switch': ['value', 'matched'],
  'action.send': ['messageId', 'sent'],
  'action.set_variable': ['value'],
  'action.wait_reply': ['text', 'replied'],
  'action.http': ['status', 'ok', 'body', 'text'],
  'action.ai': ['text', 'model'],
  'action.memory': ['value', 'found'],
  'action.run_flow': ['returns'],
  'action.group': ['ok', 'count', 'mentioned', 'messageId'],
  'action.tool': ['found', 'text', 'url'],
};

/** Steps that lead into a step, directly or not. */
export function ancestorsOf(graph: FlowGraph, nodeId: string): FlowNode[] {
  const seen = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop() as string;
    for (const e of graph.edges) {
      if (e.target === id && !seen.has(e.source)) {
        seen.add(e.source);
        stack.push(e.source);
      }
    }
  }
  return graph.nodes.filter((n) => seen.has(n.id));
}

/** What a field of one step may read: the trigger, steps before it, variables and secrets. */
export function availableData(
  graph: FlowGraph,
  nodeId: string,
  secretNames: string[],
  calledInputs: string[],
): DataItem[] {
  const items: DataItem[] = [];
  const trigger = graph.nodes.find((n) => n.type.startsWith('trigger.'));
  for (const field of TRIGGER_FIELDS[trigger?.type ?? ''] ?? []) {
    items.push({ insert: `{{trigger.${field}}}`, label: field, group: 'Trigger' });
  }
  for (const name of calledInputs) {
    items.push({ insert: `{{inputs.${name}}}`, label: name, group: 'Inputs' });
  }
  const before = ancestorsOf(graph, nodeId);
  for (const node of before) {
    if (node.type.startsWith('trigger.')) continue;
    for (const field of OUTPUT_FIELDS[node.type] ?? []) {
      items.push({ insert: referenceFor(node.name, field), label: field, group: node.name });
    }
    if (
      node.type === 'action.set_variable' &&
      typeof node.config['name'] === 'string' &&
      node.config['name']
    ) {
      items.push({
        insert: `{{vars.${node.config['name']}}}`,
        label: node.config['name'],
        group: 'Variables',
      });
    }
  }
  for (const name of secretNames) {
    items.push({ insert: `{{secrets.${name}}}`, label: name, group: 'Secrets' });
  }
  return items;
}

export const TRIGGER_SAMPLES: Record<string, Record<string, unknown>> = {
  'trigger.message': {
    text: 'What is the price?',
    chatId: '254700000000@s.whatsapp.net',
    from: '254700000000',
  },
  'trigger.webhook': { name: 'Amina', amount: 1200 },
  'trigger.schedule': {},
  'trigger.session_status': { status: 'disconnected', name: 'Main number' },
  'trigger.status_received': { from: '254700000000', text: 'Open today' },
  'trigger.error': {},
  'trigger.called': {},
};
