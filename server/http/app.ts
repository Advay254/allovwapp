import { randomBytes } from 'node:crypto';
import { CEILING_BYTES } from '../media/media-limit.js';
import { registerStatusScheduleRoutes } from '../statuses/status-schedule.js';
import { registerAvatarRoutes } from '../members/avatar-routes.js';
import { join } from 'node:path';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { API_PREFIX, REQUEST_ID_HEADER } from '@allov/shared';
import { registerAuditRoutes } from '../audit/audit-routes.js';
import { registerAuthRoutes } from '../auth/auth-routes.js';
import { registerApiKeyRoutes } from '../keys/apikey-routes.js';
import { registerChatRoutes } from '../chats/chat-routes.js';
import { registerFlowActionRoutes } from '../flows/flow-routes-actions.js';
import { registerFlowRoutes } from '../flows/flow-routes.js';
import { registerFlowRunRoutes } from '../flows/flow-routes-runs.js';
import { registerFlowHookRoutes } from '../flows/flow-hook-routes.js';
import { registerEventRoutes } from '../events/event-routes.js';
import { registerGroupRoutes } from '../groups/group-routes.js';
import { registerMessageActionRoutes } from '../messages/message-action-routes.js';
import { registerMessageRoutes } from '../messages/message-routes.js';
import { auditSource } from '../audit/audit-service.js';
import { MCP_INTERNAL_HEADER, MCP_INTERNAL_TOKEN } from '../mcp/mcp-server.js';
import { registerMediaLinkRoutes } from '../media/media-link-routes.js';
import { registerMcpRoutes } from '../mcp/mcp-routes.js';
import { maskForGuest } from '../members/guest-mask.js';
import { registerDeletedRoutes } from '../messages/message-deleted-routes.js';
import { registerSafetyRoutes } from '../sessions/session-safety-routes.js';
import { registerGuestRoutes } from '../members/guest-routes.js';
import { registerMemberRoutes } from '../members/member-routes.js';
import { registerMetricsRoutes } from '../metrics/metrics-routes.js';
import { registerSettingsRoutes } from '../settings/settings-routes.js';
import { registerStatusRoutes } from '../statuses/status-routes.js';
import { registerViewOnceRoutes } from '../view-once/view-once-routes.js';
import { registerAutomationRoutes } from '../sessions/session-automation-routes.js';
import { registerSessionRoutes } from '../sessions/session-routes.js';
import { registerWebhookRoutes } from '../webhooks/webhook-routes.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { createCryptoBox } from '../lib/crypto-box.js';
import { registerSystemRoutes } from '../system/system-routes.js';
import { registerWorkspaceRoutes } from '../workspaces/workspace-routes.js';
import { registerErrorHandling } from './error-handler.js';
import { registerDocsRoutes } from './docs-routes.js';
import { registerPublicRoutes } from './public-routes.js';
import { applySecurityHeaders } from './security-headers.js';
import { createSpa, findWebDist } from './spa.js';

const BODY_LIMIT_BYTES = 1_048_576;
/** The one route that takes a file as its body. Every other route keeps the 1 MB limit. */
const UPLOAD_PATH = /^\/api\/v1\/sessions\/[0-9a-fA-F-]{36}\/messages\/upload(\?|$)/;

/** Action routes that take no body. An empty JSON body is read as {} only on these. */
const EMPTY_BODY_OK =
  /^\/api\/v1\/flows\/[0-9a-fA-F-]{36}\/(publish|unpublish|archive|unarchive|test)(\?|$)/;

export interface BuildAppOptions {
  /** Folder holding the built dashboard. Defaults to web/dist. Null means not built. */
  webDist?: string | null;
}

export async function buildApp(
  ctx: AppContext,
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const webDist = options.webDist === undefined ? findWebDist() : options.webDist;
  const spa = createSpa(ctx.config, webDist);

  const app = Fastify({
    // Typed as the base logger so the app keeps the plain FastifyInstance type everywhere.
    loggerInstance: ctx.logger as FastifyBaseLogger,
    // Trust exactly one proxy hop, the platform's own. A client cannot add more.
    trustProxy: (_address: string, hop: number) => hop < 1,
    bodyLimit: BODY_LIMIT_BYTES,
    // Ids are generated here and never taken from the client, so logs cannot be poisoned.
    genReqId: () => `req_${randomBytes(8).toString('hex')}`,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    forceCloseConnections: 'idle',
    ajv: { customOptions: { removeAdditional: false, coerceTypes: 'array', allErrors: false } },
  });

  // A POST with a JSON content type and no body is read as {} on the action routes above only.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim() === '') {
      if (request.method === 'POST' && EMPTY_BODY_OK.test(request.url)) return done(null, {});
      const err = new Error('Body cannot be empty when content-type is set to application/json');
      return done(Object.assign(err, { statusCode: 400 }), undefined);
    }
    try {
      return done(null, JSON.parse(text));
    } catch {
      return done(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }), undefined);
    }
  });

  app.decorateRequest('auth', null);
  app.decorateRequest('principal', null);
  await app.register(cookie);

  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
    // Calls made by the MCP layer inside this process are labelled in the audit log.
    if (request.headers[MCP_INTERNAL_HEADER] === MCP_INTERNAL_TOKEN) auditSource.enterWith('mcp');
  });
  // An onRequest hook so the refusal comes before any other check, including the database one.
  app.addHook('onRequest', async (request) => {
    const encoding = request.headers['content-encoding'];
    if (encoding && encoding.toLowerCase() !== 'identity') {
      throw new AppError('validation_failed', {
        statusCode: 415,
        message: 'Compressed request bodies are not accepted.',
      });
    }
    // Refuse an oversized body from its declared length, before anything else runs.
    const declared = Number(request.headers['content-length'] ?? 0);
    const limit = UPLOAD_PATH.test(request.url) ? CEILING_BYTES : BODY_LIMIT_BYTES;
    if (Number.isFinite(declared) && declared > limit) {
      throw new AppError('payload_too_large');
    }
  });
  app.addHook('onSend', async (request, reply, payload) => {
    applySecurityHeaders(reply, ctx.config, request.url);
    return payload;
  });

  registerErrorHandling(app);

  if (webDist) {
    await app.register(fastifyStatic, {
      root: join(webDist, 'assets'),
      prefix: '/assets/',
      dotfiles: 'deny',
      index: false,
      allowedPath: (path) => !path.endsWith('.map'),
      setHeaders: (res) => {
        res.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
  }

  await registerDocsRoutes(app, ctx);
  registerFlowHookRoutes(app, ctx);
  registerMediaLinkRoutes(app, ctx);
  registerMcpRoutes(app, ctx);
  registerPublicRoutes(app, ctx, spa, webDist);

  await app.register(
    async (api) => {
      api.addHook('onRequest', async () => {
        if (!ctx.database.isReady()) throw new AppError('database_unavailable');
      });
      registerAuthRoutes(api, ctx);
      registerWorkspaceRoutes(api, ctx);
      registerAuditRoutes(api, ctx);
      registerSystemRoutes(api, ctx);
      const box = createCryptoBox(ctx.config.encryptionKey);
      registerSessionRoutes(api, ctx, box);
      registerMessageRoutes(api, ctx);
      registerApiKeyRoutes(api, ctx);
      registerWebhookRoutes(api, ctx, box);
      registerChatRoutes(api, ctx);
      registerMessageActionRoutes(api, ctx);
      registerGroupRoutes(api, ctx);
      registerStatusRoutes(api, ctx);
      registerStatusScheduleRoutes(api, ctx);
      registerViewOnceRoutes(api, ctx);
      registerSettingsRoutes(api, ctx);
      registerMetricsRoutes(api, ctx);
      registerAutomationRoutes(api, ctx);
      registerEventRoutes(api, ctx);
      registerFlowRoutes(api, ctx);
      registerFlowActionRoutes(api, ctx);
      registerFlowRunRoutes(api, ctx);
      registerMemberRoutes(api, ctx);
      registerAvatarRoutes(api, ctx);
      registerGuestRoutes(api, ctx);
      registerSafetyRoutes(api, ctx);
      registerDeletedRoutes(api, ctx);
      api.addHook('onSend', async (request, reply, payload) => {
        if (request.principal?.role !== 'guest') return payload;
        if (!String(reply.getHeader('content-type') ?? '').includes('json')) return payload;
        if (typeof payload !== 'string') return payload;
        try {
          return JSON.stringify(maskForGuest(JSON.parse(payload)));
        } catch {
          return payload;
        }
      });
    },
    { prefix: API_PREFIX },
  );

  app.setNotFoundHandler(async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (path.startsWith('/api/') || path.startsWith('/assets/')) {
      return reply
        .status(404)
        .type('application/json; charset=utf-8')
        .send({
          error: {
            code: 'not_found',
            message: 'That item was not found.',
            requestId: request.id,
          },
        });
    }
    return reply
      .status(404)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(spa.notFound());
  });

  return app;
}
