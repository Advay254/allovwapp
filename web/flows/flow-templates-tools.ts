import type { FlowNode } from '@allov/shared';
import { edge } from './flow-template-edge';
import type { FlowTemplate } from './flow-templates';

/** Command style flows. Each one starts when a message begins with its command. */
const trigger = (mode: 'equals' | 'starts_with', value: string): FlowNode => ({
  id: 'trigger',
  type: 'trigger.message',
  name: 'Command',
  position: { x: 0, y: 0 },
  config: { chatType: 'any', senders: [], mode, value },
});

const sendText = (id: string, name: string, text: string, y: number, x = 0): FlowNode => ({
  id,
  type: 'action.send',
  name,
  position: { x, y },
  config: { to: 'chat', recipient: '', type: 'text', text },
});

/** Tool, then one text answer. The tool always has text, also when it found nothing. */
export const TOOL_TEMPLATES: FlowTemplate[] = [
  {
    id: 'tag-everyone',
    name: 'Tag everyone',
    description:
      'An admin writes .tagall and a message in a group, and everyone is mentioned in one message.',
    graph: {
      nodes: [
        {
          ...trigger('starts_with', '.tagall'),
          config: { chatType: 'group', senders: [], mode: 'starts_with', value: '.tagall' },
        },
        {
          id: 'tag',
          type: 'action.group',
          name: 'Mention everyone',
          position: { x: 0, y: 160 },
          config: {
            operation: 'tag_all',
            groupId: '',
            text: '{{trigger.args}}',
            target: 'quoted',
            members: '',
            requireAdmin: true,
          },
        },
      ],
      edges: [edge('e1', 'trigger', 'tag')],
    },
  },
  {
    id: 'remove-member',
    name: 'Remove a member',
    description:
      'An admin replies to a member with .ban and the member is removed. The linked number must be an admin.',
    graph: {
      nodes: [
        {
          ...trigger('equals', '.ban'),
          config: { chatType: 'group', senders: [], mode: 'equals', value: '.ban' },
        },
        {
          id: 'remove',
          type: 'action.group',
          name: 'Remove member',
          position: { x: 0, y: 160 },
          errorBranch: true,
          config: {
            operation: 'remove',
            groupId: '',
            text: '',
            target: 'quoted',
            members: '',
            requireAdmin: true,
          },
        },
        sendText('done', 'Confirm', 'Removed.', 320, -140),
        sendText('failed', 'Explain', 'That did not work. {{error.message}}', 320, 160),
      ],
      edges: [
        edge('e1', 'trigger', 'remove'),
        edge('e2', 'remove', 'done'),
        edge('e3', 'remove', 'failed', 'error'),
      ],
    },
  },
];
