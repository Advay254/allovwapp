import type { FastifyInstance } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { MCP_PATH } from '@allov/shared';
import { authenticatePrincipal, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { buildMcpServer } from './mcp-server.js';

/**
 * Streamable HTTP MCP endpoint. Stateless: each request is one exchange. It accepts an API key
 * only (Authorization: Bearer allov_...), never the dashboard cookie, so a browser cannot be
 * tricked into calling it.
 */
export function registerMcpRoutes(app: FastifyInstance, ctx: AppContext): void {
  const guard = authenticatePrincipal(ctx);

  app.post(MCP_PATH, { onRequest: guard }, async (request, reply) => {
    if (!ctx.database.isReady()) throw new AppError('database_unavailable');
    const principal = requirePrincipal(request);
    const header = request.headers.authorization;
    if (principal.kind !== 'key' || typeof header !== 'string') {
      throw new AppError('invalid_api_key');
    }
    const settings = await getSettings(ctx).forWorkspace(principal.workspaceId);
    if (!settings.mcp.enabled) throw new AppError('mcp_disabled');
    const server = buildMcpServer(app, {
      authorization: header,
      ip: request.ip,
      scopes: principal.scopes ?? new Set<string>(),
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.hijack();
    reply.raw.setHeader('cache-control', 'no-store');
    reply.raw.setHeader('x-content-type-options', 'nosniff');
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });

  // Stateless server: there is no stream to open and no session to end.
  const notAllowed = async (
    _request: unknown,
    reply: { status: (n: number) => { send: (b: unknown) => unknown } },
  ) =>
    reply.status(405).send({ error: { code: 'validation_failed', message: 'Use POST for MCP.' } });
  app.get(MCP_PATH, notAllowed as never);
  app.delete(MCP_PATH, notAllowed as never);
}
