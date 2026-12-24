import { Type } from '@sinclair/typebox';
import {
  ApiKeyCreateBodySchema,
  FLOW_NODE_TYPES,
  FlowExportSchema,
  WebhookCreateBodySchema,
  WebhookUpdateBodySchema,
} from '@allov/shared';
import type { McpTool } from './mcp-types.js';

const Id = Type.String({ format: 'uuid', description: 'The id of the item.' });
const Confirm = Type.String({
  format: 'uuid',
  description: 'Repeat the same id to confirm. This cannot be undone.',
});
const only = (id: string) => Type.Object({ [id]: Id }, { additionalProperties: false });
const confirmed = (id: string) =>
  Type.Object({ [id]: Id, confirm: Confirm }, { additionalProperties: false });
const str = (v: unknown): string => String(v);
const rest = (a: Record<string, unknown>, drop: string[]) =>
  Object.fromEntries(Object.entries(a).filter(([k]) => !drop.includes(k)));

/** A webhook signing secret is for a person. It never goes out through MCP. */
function withoutSigningSecret(result: unknown): unknown {
  const endpoint = (result as { endpoint?: unknown } | null)?.endpoint;
  return {
    endpoint,
    note: 'The signing secret is not returned over MCP. Create the webhook in the dashboard if you need to check signatures.',
  };
}

export const ADMIN_TOOLS: McpTool[] = [
  {
    name: 'api_keys_list',
    description: 'List API keys with scopes and expiry. Secrets are never returned.',
    scope: 'keys:manage',
    input: Type.Object({}, { additionalProperties: false }),
    call: () => ({ method: 'GET', path: '/api-keys' }),
  },
  {
    name: 'api_keys_create',
    description:
      'Create an API key with only scopes this key already has (never keys:manage). The secret is in this answer only. Expires after 90 days unless expiresInDays says otherwise.',
    scope: 'keys:manage',
    input: ApiKeyCreateBodySchema,
    call: (a) => ({ method: 'POST', path: '/api-keys', body: a }),
  },
  {
    name: 'api_keys_revoke',
    description: 'Revoke a key that this key created. confirm must equal keyId.',
    scope: 'keys:manage',
    input: confirmed('keyId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/api-keys/${str(a['keyId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'messages_media_link',
    description:
      'Get a download URL for the file of one message. It needs no login or API key, works for 10 minutes and serves only that file.',
    scope: 'messages:read',
    input: only('messageId'),
    call: (a) => ({ method: 'POST', path: `/messages/${str(a['messageId'])}/media-link` }),
  },
  {
    name: 'webhooks_create',
    description: 'Create a webhook endpoint. The signing secret is not returned over MCP.',
    scope: 'webhooks:manage',
    input: WebhookCreateBodySchema,
    call: (a) => ({ method: 'POST', path: '/webhooks', body: a }),
    clean: withoutSigningSecret,
  },
  {
    name: 'webhooks_update',
    description: 'Change the address, events, session filter or active state of a webhook.',
    scope: 'webhooks:manage',
    input: Type.Composite([only('webhookId'), WebhookUpdateBodySchema], {
      additionalProperties: false,
    }),
    call: (a) => ({
      method: 'PATCH',
      path: `/webhooks/${str(a['webhookId'])}`,
      body: rest(a, ['webhookId']),
    }),
  },
  {
    name: 'webhooks_delete',
    description: 'Delete a webhook endpoint. confirm must equal webhookId.',
    scope: 'webhooks:manage',
    input: confirmed('webhookId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/webhooks/${str(a['webhookId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'webhooks_test',
    description: 'Queue a test delivery to a webhook endpoint.',
    scope: 'webhooks:manage',
    input: only('webhookId'),
    call: (a) => ({ method: 'POST', path: `/webhooks/${str(a['webhookId'])}/test` }),
  },
  {
    name: 'flows_delete',
    description: 'Delete an archived flow for good. confirm must equal flowId.',
    scope: 'flows:write',
    input: confirmed('flowId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/flows/${str(a['flowId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'flows_export',
    description: 'Export the draft of a flow as JSON. Exports hold no secrets.',
    scope: 'flows:read',
    input: only('flowId'),
    call: (a) => ({ method: 'GET', path: `/flows/${str(a['flowId'])}/export` }),
  },
  {
    name: 'flows_import',
    description: 'Create a draft flow from an exported flow.',
    scope: 'flows:write',
    input: FlowExportSchema,
    call: (a) => ({ method: 'POST', path: '/flows/import', body: a }),
  },
  {
    name: 'flows_node_schema',
    description:
      'Exact config fields, output handles and trigger variables of every flow node type, with the condition format. Read this before building a flow.',
    scope: 'flows:read',
    input: Type.Object(
      { type: Type.Optional(Type.Union(FLOW_NODE_TYPES.map((t) => Type.Literal(t)))) },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'GET', path: '/flows/node-schema', query: a }),
  },
];
