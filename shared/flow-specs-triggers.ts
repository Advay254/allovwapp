import type { Spec } from './flow-spec-kit.js';
import { arr, clip, str } from './flow-spec-kit.js';
import type { FlowNodeType } from './flow-model.js';
import { parseCron, validTimeZone } from './flow-cron.js';

export const TRIGGER_SPECS: Partial<Record<FlowNodeType, Spec>> = {
  'trigger.message': {
    type: 'trigger.message',
    group: 'Triggers',
    label: 'New message',
    help: 'Starts when someone sends a message to your number.',
    defaults: () => ({ chatType: 'direct', senders: [], mode: 'any', value: '' }),
    check: (c) =>
      str(c['mode']) !== 'any' && !str(c['value']) ? ['needs the text to look for'] : [],
    summary: (c) =>
      str(c['mode']) === 'any' || !str(c['mode'])
        ? 'any message'
        : `${str(c['mode']).replace('_', ' ')} "${clip(str(c['value']))}"`,
  },
  'trigger.webhook': {
    type: 'trigger.webhook',
    group: 'Triggers',
    label: 'Incoming webhook',
    help: 'Starts when another app calls a private web address.',
    defaults: () => ({ sample: {} }),
    check: () => [],
    summary: () => 'secret web address',
  },
  'trigger.schedule': {
    type: 'trigger.schedule',
    group: 'Triggers',
    label: 'Schedule',
    help: 'Starts at times you choose, for example every day at 09:00.',
    defaults: () => ({ cron: '0 9 * * *', timezone: 'UTC' }),
    check: (c) => {
      const cron = parseCron(str(c['cron']));
      if (!cron) return ['has a schedule that cannot be read'];
      return validTimeZone(str(c['timezone']) || 'UTC') ? [] : ['has an unknown time zone'];
    },
    summary: (c) => `${str(c['cron'])} ${str(c['timezone'])}`.trim(),
  },
  'trigger.session_status': {
    type: 'trigger.session_status',
    group: 'Triggers',
    label: 'Session status change',
    help: 'Starts when the linked phone connects, disconnects or logs out.',
    defaults: () => ({ statuses: ['disconnected'] }),
    check: (c) => (arr(c['statuses']).length ? [] : ['needs at least one status']),
    summary: (c) => arr<string>(c['statuses']).join(', ') || 'no status chosen',
  },
  'trigger.status_received': {
    type: 'trigger.status_received',
    group: 'Triggers',
    label: 'Status received',
    help: 'Starts when a contact posts a WhatsApp status.',
    defaults: () => ({ senders: [] }),
    check: () => [],
    summary: (c) => (arr(c['senders']).length ? 'chosen contacts' : 'any contact'),
  },
  'trigger.error': {
    type: 'trigger.error',
    group: 'Triggers',
    label: 'Error trigger',
    help: 'Starts when another flow reports a failed run to this one.',
    defaults: () => ({
      sample: {
        workflow: { id: 'flow-id', name: 'Example flow' },
        run: { id: 'run-id', status: 'failed', trigger: 'New message' },
        node: { id: 'n1', name: 'Send message', type: 'action.send' },
        error: { code: 'http_429', message: 'The server answered 429.', attempts: 3 },
      },
    }),
    check: () => [],
    summary: () => 'another flow failed',
  },
  'trigger.called': {
    type: 'trigger.called',
    group: 'Triggers',
    label: 'Called by another flow',
    help: 'Starts only when another flow uses a Run flow step to call this one.',
    defaults: () => ({ inputs: [], sample: {} }),
    check: (c) =>
      arr<{ name?: string }>(c['inputs']).some(
        (i) => !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(str(i.name)),
      )
        ? ['has an input with an invalid name']
        : [],
    summary: (c) => `${arr(c['inputs']).length} input(s)`,
  },
};
