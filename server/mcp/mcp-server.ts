import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { FormatRegistry } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { API_PREFIX, APP_VERSION, ERROR_CODES, type ApiKeyScope } from '@allov/shared';
import { FLOW_TOOLS } from './mcp-tools-flows.js';
import { ADMIN_TOOLS } from './mcp-tools-admin.js';
import { GATEWAY_TOOLS } from './mcp-tools-gateway.js';
import type { McpTool, RestCall } from './mcp-types.js';

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
// Tool inputs are checked with TypeBox. It does not know the uuid format until it is told.
if (!FormatRegistry.Has('uuid')) FormatRegistry.Set('uuid', (v) => UUID.test(v));

const TOOLS: McpTool[] = [...GATEWAY_TOOLS, ...FLOW_TOOLS, ...ADMIN_TOOLS];
const MAX_OUTPUT = 100_000;

/** Marks a request made by this MCP layer. The value is random per process and never leaves it. */
export const MCP_INTERNAL_HEADER = 'x-allov-internal-source';
export const MCP_INTERNAL_TOKEN = randomBytes(24).toString('base64url');

/** A key with a write scope also reads, as in the REST API. */
export function toolVisible(tool: McpTool, scopes: ReadonlySet<string>): boolean {
  if (scopes.has(tool.scope)) return true;
  return (
    (tool.scope === 'sessions:read' && scopes.has('sessions:write')) ||
    (tool.scope === 'flows:read' && scopes.has('flows:write'))
  );
}

export interface McpCaller {
  authorization: string;
  ip: string;
  scopes: ReadonlySet<string>;
}

const text = (value: unknown, isError = false) => ({
  content: [{ type: 'text' as const, text: clip(JSON.stringify(value)) }],
  ...(isError ? { isError: true } : {}),
});

function clip(json: string): string {
  return json.length > MAX_OUTPUT ? `${json.slice(0, MAX_OUTPUT)} [output cut]` : json;
}

const failure = (code: keyof typeof ERROR_CODES | string, message: string) =>
  text({ error: { code, message } }, true);

function url(call: RestCall): string {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(call.query ?? {})) {
    if (v !== undefined && v !== null) query.set(k, String(v));
  }
  const qs = query.toString();
  return `${API_PREFIX}${call.path}${qs ? `?${qs}` : ''}`;
}

/** One MCP server for one request, listing and running only what the key's scopes allow. */
export function buildMcpServer(app: FastifyInstance, caller: McpCaller): Server {
  const server = new Server(
    { name: 'allovwapp', version: APP_VERSION },
    { capabilities: { tools: {} } },
  );
  const visible = TOOLS.filter((t) => toolVisible(t, caller.scopes));

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: visible.map((t) => ({
      name: t.name,
      description: t.description,
      // Hints for the client, from the tool name. The REST API still enforces every rule.
      annotations: {
        readOnlyHint:
          /_(list|get|list_endpoints|list_deliveries|run_history|run_detail|export|node_schema|link_status|capabilities|media_link|validate)$/.test(
            t.name,
          ),
        destructiveHint: /_(revoke|delete|update|update_draft)$/.test(t.name),
      },
      inputSchema: JSON.parse(JSON.stringify(t.input)) as { type: 'object' },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = visible.find((t) => t.name === request.params.name);
    if (!tool) {
      return failure('insufficient_scope', ERROR_CODES.insufficient_scope.message);
    }
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    if (!Value.Check(tool.input, args)) {
      const first = [...Value.Errors(tool.input, args)][0];
      const field = (first?.path ?? '').replace(/[^A-Za-z0-9_]/g, '');
      return failure(
        'validation_failed',
        field ? `Check the field "${field}" and try again.` : ERROR_CODES.validation_failed.message,
      );
    }
    const call = tool.call(args);
    const hasBody = call.method === 'POST' || call.method === 'PATCH';
    const response = await app.inject({
      method: call.method,
      url: url(call),
      remoteAddress: caller.ip,
      headers: {
        authorization: caller.authorization,
        [MCP_INTERNAL_HEADER]: MCP_INTERNAL_TOKEN,
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
      },
      ...(hasBody ? { payload: JSON.stringify(call.body ?? {}) } : {}),
    });
    let body: unknown = null;
    try {
      body = response.body ? JSON.parse(response.body) : null;
    } catch {
      body = null;
    }
    if (response.statusCode >= 400) {
      const e = (body as { error?: { code?: string; message?: string } } | null)?.error;
      return failure(e?.code ?? 'internal_error', e?.message ?? ERROR_CODES.internal_error.message);
    }
    return text(tool.clean ? tool.clean(body) : body);
  });
  return server;
}

export const MCP_TOOL_NAMES = TOOLS.map((t) => t.name);
export type { ApiKeyScope };
