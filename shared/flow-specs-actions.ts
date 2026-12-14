import type { Spec } from './flow-spec-kit.js';
import { clip, str } from './flow-spec-kit.js';
import { FLOW_UTILITIES, GROUP_OPERATIONS } from './flow-tool-catalog.js';
import type { FlowNodeType } from './flow-model.js';

export const ACTION_SPECS: Partial<Record<FlowNodeType, Spec>> = {
  'action.send': {
    type: 'action.send',
    group: 'Actions',
    label: 'Send message',
    help: 'Sends a message. It follows the same safety rules as every other message.',
    defaults: () => ({ to: 'chat', recipient: '', type: 'text', text: '' }),
    check: (c) => {
      const p: string[] = [];
      if (str(c['to']) === 'custom' && !str(c['recipient'])) p.push('has no recipient');
      const type = str(c['type']) || 'text';
      if (type === 'text' && !str(c['text'])) p.push('has no message text');
      if (['image', 'video', 'document', 'audio', 'voice'].includes(type) && !str(c['url'])) {
        p.push('has no file address');
      }
      if (type === 'sticker' && (str(c['source']) || 'url') === 'url' && !str(c['url'])) {
        p.push('has no picture address');
      }
      if (type === 'location' && (!str(c['latitude']) || !str(c['longitude']))) {
        p.push('has no location');
      }
      if (type === 'contact' && (!str(c['contactName']) || !str(c['contactPhone']))) {
        p.push('has no contact details');
      }
      return p;
    },
    summary: (c) =>
      str(c['type']) === 'text' || !c['type'] ? clip(str(c['text'])) : str(c['type']),
  },
  'action.react': {
    type: 'action.react',
    group: 'Actions',
    label: 'React',
    help: 'Reacts to the message that started the flow, or to another message.',
    defaults: () => ({ emoji: '', target: 'trigger', messageId: '' }),
    check: (c) => (str(c['emoji']) ? [] : ['has no reaction']),
    summary: (c) => str(c['emoji']) || 'no reaction chosen',
  },
  'action.mark_read': {
    type: 'action.mark_read',
    group: 'Actions',
    label: 'Mark as read',
    help: 'Marks the incoming message as read.',
    defaults: () => ({}),
    check: () => [],
    summary: () => 'trigger message',
  },
  'action.set_variable': {
    type: 'action.set_variable',
    group: 'Actions',
    label: 'Set variable',
    help: 'Saves a value for later steps in this run.',
    defaults: () => ({ name: '', value: '' }),
    check: (c) =>
      /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(str(c['name'])) ? [] : ['needs a variable name'],
    summary: (c) => str(c['name']) || 'no name',
  },
  'action.wait': {
    type: 'action.wait',
    group: 'Actions',
    label: 'Wait',
    help: 'Pauses the run for a fixed time.',
    defaults: () => ({ seconds: 5 }),
    check: (c) => (Number(c['seconds']) >= 1 ? [] : ['needs a wait of at least 1 second']),
    summary: (c) => `${Number(c['seconds']) || 0} seconds`,
  },
  'action.wait_reply': {
    type: 'action.wait_reply',
    group: 'Actions',
    label: 'Wait for reply',
    help: 'Waits for the next message from the same chat, or follows No reply after the time you set.',
    defaults: () => ({ timeoutSeconds: 300 }),
    outputs: () => [
      { id: 'reply', label: 'Reply' },
      { id: 'noreply', label: 'No reply' },
    ],
    check: (c) => (Number(c['timeoutSeconds']) >= 1 ? [] : ['needs a time to wait']),
    summary: (c) => `up to ${Number(c['timeoutSeconds']) || 0} seconds`,
  },
  'action.http': {
    type: 'action.http',
    group: 'Actions',
    label: 'HTTP request',
    help: 'Calls a web address and keeps the answer for later steps.',
    defaults: () => ({ method: 'GET', url: '', headers: [], body: '', timeoutSeconds: 15 }),
    check: (c) => (str(c['url']) ? [] : ['has no web address']),
    summary: (c) => `${str(c['method']) || 'GET'} ${clip(str(c['url']))}`,
  },
  'action.ai': {
    type: 'action.ai',
    group: 'Actions',
    label: 'AI reply',
    help: 'Asks your AI endpoint for text. The text is only sent if a Send message step uses it.',
    defaults: () => ({
      systemPrompt: '',
      userPrompt: '{{trigger.text}}',
      model: '',
      temperature: 0.7,
      maxTokens: 400,
      historyCount: 0,
      timeoutSeconds: 30,
      onError: 'fail',
    }),
    check: (c) => (str(c['userPrompt']) ? [] : ['has no prompt']),
    summary: (c) => clip(str(c['userPrompt'])),
  },
  'action.memory': {
    type: 'action.memory',
    group: 'Actions',
    label: 'Memory',
    help: 'Remembers a small value between messages, or reads or deletes one.',
    defaults: () => ({
      operation: 'set',
      key: '',
      value: '',
      scope: 'chat',
      shared: false,
      expiryHours: 24,
      defaultValue: '',
    }),
    check: (c) => {
      const out: string[] = [];
      if (!str(c['key'])) out.push('has no key');
      const scope = str(c['scope']);
      if (scope && !['chat', 'session', 'workspace'].includes(scope)) {
        out.push(`has an unknown memory scope. Choose chat, session or workspace`);
      }
      return out;
    },
    summary: (c) => `${str(c['operation']) || 'set'} ${str(c['key'])}`.trim(),
  },
  'action.run_flow': {
    type: 'action.run_flow',
    group: 'Actions',
    label: 'Run flow',
    help: 'Runs another published flow that starts with Called by another flow.',
    defaults: () => ({ flowId: '', inputs: [], wait: true }),
    check: (c) => (str(c['flowId']) ? [] : ['has no flow chosen']),
    summary: (c) => (c['wait'] === false ? 'start and continue' : 'wait for result'),
  },
  'action.group': {
    type: 'action.group',
    group: 'Actions',
    label: 'Group',
    help: 'Mentions everyone, adds, removes, promotes or demotes a member, or locks the group. The linked number must be an admin.',
    defaults: () => ({
      operation: 'tag_all',
      groupId: '',
      text: '{{trigger.args}}',
      target: 'quoted',
      members: '',
      requireAdmin: true,
    }),
    check: (c) => {
      const p: string[] = [];
      const op = str(c['operation']) || 'tag_all';
      if (!GROUP_OPERATIONS.some(([id]) => id === op)) p.push('has an unknown operation');
      if (['add', 'remove', 'promote', 'demote'].includes(op)) {
        if ((str(c['target']) || 'quoted') === 'custom' && !str(c['members'])) {
          p.push('has no members');
        }
      }
      return p;
    },
    summary: (c) =>
      GROUP_OPERATIONS.find(([id]) => id === (str(c['operation']) || 'tag_all'))?.[1] ?? 'Group',
  },
  'action.tool': {
    type: 'action.tool',
    group: 'Actions',
    label: 'Tool',
    help: 'Ready made utilities: shorten a link, lyrics, movie info, wallpapers, avatars, screenshots and downloads. Each answers with found, text and url.',
    defaults: () => ({ tool: 'shorten', query: '{{trigger.args}}', option: '' }),
    check: (c) => {
      const tool = FLOW_UTILITIES.find((t) => t.id === str(c['tool']));
      if (!tool) return ['has no tool chosen'];
      const optional = ['avatar', 'text_sticker', 'smooth_video', 'slow_motion'];
      return optional.includes(tool.id) || str(c['query']) ? [] : ['has no input'];
    },
    summary: (c) => FLOW_UTILITIES.find((t) => t.id === str(c['tool']))?.label ?? 'no tool chosen',
  },
};
