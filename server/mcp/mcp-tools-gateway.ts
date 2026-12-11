import { Type } from '@sinclair/typebox';
import {
  ChatListQuerySchema,
  DeliveryListQuerySchema,
  MessageListQuerySchema,
  ThreadQuerySchema,
} from '@allov/shared';
import type { McpTool } from './mcp-types.js';

const Id = Type.String({ format: 'uuid', description: 'The id of the item.' });
const only = (id: string) => Type.Object({ [id]: Id }, { additionalProperties: false });
const str = (v: unknown): string => String(v);
const rest = (args: Record<string, unknown>, drop: string[]) =>
  Object.fromEntries(Object.entries(args).filter(([k]) => !drop.includes(k)));

/** A pairing code and a QR code are only for the dashboard. They are removed from MCP output. */
function withoutChallenge(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result;
  const copy: Record<string, unknown> = { ...(result as Record<string, unknown>) };
  const hadCode = copy['pairingCode'] !== null && copy['pairingCode'] !== undefined;
  delete copy['pairingCode'];
  delete copy['qr'];
  if (hadCode)
    copy['note'] = 'A pairing code or QR is ready. Show it from the dashboard, not here.';
  return copy;
}

export const GATEWAY_TOOLS: McpTool[] = [
  {
    name: 'sessions_list',
    description: 'List WhatsApp sessions with their status.',
    scope: 'sessions:read',
    input: Type.Object({}, { additionalProperties: false }),
    call: () => ({ method: 'GET', path: '/sessions' }),
  },
  {
    name: 'sessions_get',
    description: 'Get one session: status, number and settings.',
    scope: 'sessions:read',
    input: only('sessionId'),
    call: (a) => ({ method: 'GET', path: `/sessions/${str(a['sessionId'])}` }),
  },
  {
    name: 'sessions_capabilities',
    description: 'List what a session can do, such as send media or react.',
    scope: 'sessions:read',
    input: only('sessionId'),
    call: (a) => ({ method: 'GET', path: `/sessions/${str(a['sessionId'])}/capabilities` }),
  },
  {
    name: 'sessions_link_status',
    description:
      'Check the link attempt of a session. Pairing codes and QR codes are never returned here.',
    scope: 'sessions:read',
    input: only('sessionId'),
    call: (a) => ({ method: 'GET', path: `/sessions/${str(a['sessionId'])}/link` }),
    clean: withoutChallenge,
  },
  {
    name: 'sessions_connect',
    description:
      'Start a linked session. Disconnect, logout and delete need a password and are dashboard only.',
    scope: 'sessions:write',
    input: only('sessionId'),
    call: (a) => ({ method: 'POST', path: `/sessions/${str(a['sessionId'])}/connect` }),
  },
  {
    name: 'messages_send_text',
    description: 'Send a text message from a session to a phone number or group address.',
    scope: 'messages:send',
    input: Type.Object(
      {
        sessionId: Id,
        to: Type.String({ minLength: 5, maxLength: 64 }),
        text: Type.String({ minLength: 1, maxLength: 4096 }),
        replyTo: Type.Optional(Id),
      },
      { additionalProperties: false },
    ),
    call: (a) => ({
      method: 'POST',
      path: `/sessions/${str(a['sessionId'])}/messages`,
      body: { ...rest(a, ['sessionId']), type: 'text' },
    }),
  },
  {
    name: 'messages_send_media',
    description: 'Send an image, video, document, audio file or sticker from a public web address.',
    scope: 'messages:send',
    input: Type.Object(
      {
        sessionId: Id,
        to: Type.String({ minLength: 5, maxLength: 64 }),
        type: Type.Union(
          ['image', 'video', 'document', 'audio', 'voice', 'sticker'].map((t) => Type.Literal(t)),
        ),
        url: Type.String({ maxLength: 2048 }),
        caption: Type.Optional(Type.String({ maxLength: 1024 })),
        fileName: Type.Optional(Type.String({ maxLength: 200 })),
      },
      { additionalProperties: false },
    ),
    call: (a) => ({
      method: 'POST',
      path: `/sessions/${str(a['sessionId'])}/messages`,
      body: rest(a, ['sessionId']),
    }),
  },
  {
    name: 'messages_list',
    description: 'List stored messages, newest first. Filter by session, chat or status.',
    scope: 'messages:read',
    input: MessageListQuerySchema,
    call: (a) => ({ method: 'GET', path: '/messages', query: a }),
  },
  {
    name: 'messages_get',
    description: 'Get one stored message with its delivery status.',
    scope: 'messages:read',
    input: only('messageId'),
    call: (a) => ({ method: 'GET', path: `/messages/${str(a['messageId'])}` }),
  },
  {
    name: 'chats_list',
    description: 'List the chats of one session, newest activity first.',
    scope: 'messages:read',
    input: ChatListQuerySchema,
    call: (a) => ({ method: 'GET', path: '/chats', query: a }),
  },
  {
    name: 'chats_get',
    description: 'Read the recent messages of one chat.',
    scope: 'messages:read',
    input: ThreadQuerySchema,
    call: (a) => ({ method: 'GET', path: '/chats/messages', query: a }),
  },
  {
    name: 'groups_list',
    description: 'List the WhatsApp groups a session is in, with their member counts.',
    scope: 'messages:read',
    input: only('sessionId'),
    call: (a) => ({ method: 'GET', path: `/sessions/${str(a['sessionId'])}/groups` }),
  },
  {
    name: 'groups_get',
    description:
      'Read one group: name, description, whether only admins can write, and the members with their roles.',
    scope: 'messages:read',
    input: Type.Object(
      { sessionId: Id, groupId: Type.String({ minLength: 5, maxLength: 64 }) },
      { additionalProperties: false },
    ),
    call: (a) => ({
      method: 'GET',
      path: `/sessions/${str(a['sessionId'])}/groups/${encodeURIComponent(str(a['groupId']))}`,
    }),
  },
  {
    name: 'webhooks_list_endpoints',
    description: 'List webhook endpoints. Signing secrets are never returned.',
    scope: 'webhooks:manage',
    input: Type.Object({}, { additionalProperties: false }),
    call: () => ({ method: 'GET', path: '/webhooks' }),
  },
  {
    name: 'webhooks_list_deliveries',
    description: 'List recent webhook deliveries and whether they succeeded.',
    scope: 'webhooks:manage',
    input: DeliveryListQuerySchema,
    call: (a) => ({ method: 'GET', path: '/webhooks/deliveries', query: a }),
  },
];
