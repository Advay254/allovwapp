import type { FlowTemplate } from './flow-templates';
import { edge } from './flow-template-edge';

export const MORE_TEMPLATES: FlowTemplate[] = [
  {
    id: 'lead-capture',
    name: 'Lead capture to a webhook',
    description: 'When someone writes "lead", sends their number to your own web address.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.message',
          name: 'New message',
          position: { x: 0, y: 0 },
          config: { chatType: 'direct', senders: [], mode: 'starts_with', value: 'lead' },
        },
        {
          id: 'post',
          type: 'action.http',
          name: 'Send lead',
          position: { x: 0, y: 150 },
          errorBranch: true,
          retries: 2,
          retryWaitSeconds: 3,
          config: {
            method: 'POST',
            url: 'https://example.com/leads',
            headers: [{ key: 'Authorization', value: 'Bearer {{secrets.LEADS_KEY}}' }],
            body: '{"phone":"{{trigger.from}}","text":"{{trigger.text}}"}',
            timeoutSeconds: 15,
          },
        },
        {
          id: 'thanks',
          type: 'action.send',
          name: 'Say thanks',
          position: { x: -160, y: 320 },
          config: { to: 'chat', recipient: '', type: 'text', text: 'Thanks. We will be in touch.' },
        },
        {
          id: 'sorry',
          type: 'action.send',
          name: 'Say sorry',
          position: { x: 180, y: 320 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: 'Thanks. We could not save your details just now. Please try again later.',
          },
        },
      ],
      edges: [
        edge('e1', 'trigger', 'post'),
        edge('e2', 'post', 'thanks'),
        edge('e3', 'post', 'sorry', 'error'),
      ],
    },
  },
  {
    id: 'ai-reply',
    name: 'AI reply with fallback',
    description: 'Asks your AI endpoint for an answer. If it fails, sends a polite fallback.',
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
          id: 'ai',
          type: 'action.ai',
          name: 'AI reply',
          position: { x: 0, y: 160 },
          errorBranch: true,
          retries: 1,
          config: {
            systemPrompt: 'You answer for a small business. Keep replies under 3 sentences.',
            userPrompt: '{{trigger.text}}',
            model: '',
            temperature: 0.5,
            maxTokens: 300,
            historyCount: 6,
            timeoutSeconds: 30,
            onError: 'fail',
          },
        },
        {
          id: 'send',
          type: 'action.send',
          name: 'Send answer',
          position: { x: -160, y: 340 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: '{{nodes["AI reply"].output.text}}',
          },
        },
        {
          id: 'fallback',
          type: 'action.send',
          name: 'Send fallback',
          position: { x: 180, y: 340 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'text',
            text: 'Thanks for your message. We will reply shortly.',
          },
        },
      ],
      edges: [
        edge('e1', 'trigger', 'ai'),
        edge('e2', 'ai', 'send'),
        edge('e3', 'ai', 'fallback', 'error'),
      ],
    },
  },
  {
    id: 'daily-message',
    name: 'Daily message',
    description: 'Sends a message every morning at 09:00.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.schedule',
          name: 'Schedule',
          position: { x: 0, y: 0 },
          config: { cron: '0 9 * * *', timezone: 'Africa/Nairobi' },
        },
        {
          id: 'send',
          type: 'action.send',
          name: 'Send message',
          position: { x: 0, y: 160 },
          config: {
            to: 'custom',
            recipient: '254700000000',
            type: 'text',
            text: 'Good morning. Here is your daily reminder.',
          },
        },
      ],
      edges: [edge('e1', 'trigger', 'send')],
    },
  },
  {
    id: 'error-notify',
    name: 'Error alert',
    description:
      'Starts with an Error trigger and tells you which flow failed. Choose it as the error flow of other flows.',
    graph: {
      nodes: [
        {
          id: 'trigger',
          type: 'trigger.error',
          name: 'Error trigger',
          position: { x: 0, y: 0 },
          config: {
            sample: {
              workflow: { id: 'flow-id', name: 'Example flow' },
              run: { id: 'run-id', status: 'failed' },
              node: { name: 'Send message' },
              error: { message: 'The server answered 429.' },
            },
          },
        },
        {
          id: 'send',
          type: 'action.send',
          name: 'Alert me',
          position: { x: 0, y: 150 },
          config: {
            to: 'custom',
            recipient: '254700000000',
            type: 'text',
            text: 'Flow "{{trigger.workflow.name}}" failed at "{{trigger.node.name}}": {{trigger.error.message}}',
          },
        },
      ],
      edges: [edge('e1', 'trigger', 'send')],
    },
  },
];
