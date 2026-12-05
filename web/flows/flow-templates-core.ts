import type { FlowTemplate } from './flow-templates';
import { edge } from './flow-template-edge';

export const CORE_TEMPLATES: FlowTemplate[] = [
  {
    id: 'blank',
    name: 'Blank flow',
    description: 'Start with only a New message trigger.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.message',
          name: 'New message',
          position: { x: 0, y: 0 },
          config: { chatType: 'direct', senders: [], mode: 'any', value: '' },
        },
      ],
      edges: [],
    },
  },
  {
    id: 'away-message',
    name: 'Away message',
    description: 'Replies once to anyone who writes while you are away.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.message',
          name: 'New message',
          position: { x: 0, y: 0 },
          config: { chatType: 'direct', senders: [], mode: 'any', value: '' },
        },
        {
          id: 'seen',
          type: 'action.memory',
          name: 'Already told',
          position: { x: 0, y: 150 },
          config: {
            operation: 'get',
            key: 'away_sent',
            value: '',
            scope: 'chat',
            shared: false,
            expiryHours: 12,
            defaultValue: 'no',
          },
        },
        {
          id: 'check',
          type: 'logic.if',
          name: 'Not told yet',
          position: { x: 0, y: 300 },
          config: {
            root: {
              op: 'and',
              items: [
                { left: '{{nodes["Already told"].output.value}}', operator: 'equals', right: 'no' },
              ],
            },
          },
        },
        {
          id: 'send',
          type: 'action.send',
          name: 'Send away message',
          position: { x: -160, y: 460 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: 'Thanks for your message. We are away right now and will reply when we are back.',
          },
        },
        {
          id: 'remember',
          type: 'action.memory',
          name: 'Remember',
          position: { x: -160, y: 610 },
          config: {
            operation: 'set',
            key: 'away_sent',
            value: 'yes',
            scope: 'chat',
            shared: false,
            expiryHours: 12,
            defaultValue: '',
          },
        },
      ],
      edges: [
        edge('e1', 'trigger', 'seen'),
        edge('e2', 'seen', 'check'),
        edge('e3', 'check', 'send', 'true'),
        edge('e4', 'send', 'remember'),
      ],
    },
  },
  {
    id: 'keyword-menu',
    name: 'Keyword menu',
    description: 'Replies with a different answer for 1, 2 or anything else.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.message',
          name: 'New message',
          position: { x: 0, y: 0 },
          config: { chatType: 'direct', senders: [], mode: 'any', value: '' },
        },
        {
          id: 'switch',
          type: 'logic.switch',
          name: 'Which choice',
          position: { x: 0, y: 150 },
          config: {
            value: '{{trigger.text}}',
            cases: [
              { id: 'one', label: 'Prices', operator: 'equals', value: '1' },
              { id: 'two', label: 'Hours', operator: 'equals', value: '2' },
            ],
          },
        },
        {
          id: 'prices',
          type: 'action.send',
          name: 'Send prices',
          position: { x: -260, y: 320 },
          config: { to: 'chat', recipient: '', type: 'text', text: 'Our prices start at KES 500.' },
        },
        {
          id: 'hours',
          type: 'action.send',
          name: 'Send hours',
          position: { x: 0, y: 320 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: 'We are open Monday to Saturday, 08:00 to 18:00.',
          },
        },
        {
          id: 'menu',
          type: 'action.send',
          name: 'Send menu',
          position: { x: 260, y: 320 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: 'Reply 1 for prices or 2 for opening hours.',
          },
        },
      ],
      edges: [
        edge('e1', 'trigger', 'switch'),
        edge('e2', 'switch', 'prices', 'one'),
        edge('e3', 'switch', 'hours', 'two'),
        edge('e4', 'switch', 'menu', 'default'),
      ],
    },
  },
];
