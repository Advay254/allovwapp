import { removeSessionChatMedia } from '../messages/message-media-store.js';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import {
  CapabilityListSchema,
  GatewaySessionListSchema,
  GatewaySessionSchema,
  IdParamsSchema,
  LinkStartBodySchema,
  LinkStatusSchema,
  SessionEventsQuerySchema,
  SessionEventsSchema,
  SessionNameBodySchema,
  type LinkMethod,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { sessions } from '../db/schema.js';
import { requireConfirmation } from '../http/confirm-guard.js';
import {
  authenticatePrincipal,
  authorize,
  mayViewChallenge,
  requirePrincipal,
  type Principal,
} from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import type { CryptoBox } from '../lib/crypto-box.js';
import { wake } from '../lib/wake.js';
import { hasCapability, listCapabilities } from '../provider/provider-capabilities.js';
import { cancelLink, getLinkStatus, startLink } from './session-link.js';
import {
  createSessionRow,
  getSessionRow,
  listSessionEvents,
  listSessionRows,
  toSessionDto,
  type SessionRow,
} from './session-service.js';

const DeleteResultSchema = Type.Object({ ok: Type.Boolean(), pending: Type.Boolean() });

const DELETE_WAIT_MS = 8000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function registerSessionRoutes(app: FastifyInstance, ctx: AppContext, box: CryptoBox): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  // The database connects in the background, so it is read when a request arrives.
  const dbOf = () => ctx.database.db;

  const audit = (
    request: FastifyRequest,
    principal: Principal,
    action: string,
    session: { id: string; name: string },
    metadata: Record<string, unknown> = {},
  ) =>
    recordAudit(
      dbOf(),
      {
        workspaceId: principal.workspaceId,
        actorUserId: principal.userId,
        action,
        targetType: 'session',
        targetId: session.id,
        metadata: { actor: principal.actor, name: session.name, ...metadata },
        requestId: request.id,
        ip: request.ip,
      },
      request.log,
    );

  const load = (principal: Principal, id: string): Promise<SessionRow> =>
    getSessionRow(dbOf(), principal.workspaceId, id);

  r.post(
    '/sessions',
    {
      onRequest: guard,
      schema: { body: SessionNameBodySchema, response: { 201: GatewaySessionSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:write', true);
      const row = await createSessionRow(
        dbOf(),
        principal.workspaceId,
        request.body.name,
        ctx.config.maxSessions,
      );
      await audit(request, principal, 'session.created', row);
      return reply.status(201).send(toSessionDto(row));
    },
  );

  r.get(
    '/sessions',
    { onRequest: guard, schema: { response: { 200: GatewaySessionListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      const rows = await listSessionRows(dbOf(), principal.workspaceId);
      return { items: rows.map(toSessionDto), maxSessions: ctx.config.maxSessions };
    },
  );

  r.get(
    '/sessions/:id',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: GatewaySessionSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      return toSessionDto(await load(principal, request.params.id));
    },
  );

  r.get(
    '/sessions/:id/capabilities',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: CapabilityListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      await load(principal, request.params.id);
      return { items: listCapabilities() };
    },
  );

  r.post(
    '/sessions/:id/link',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: LinkStartBodySchema,
        response: { 202: LinkStatusSchema },
      },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:write', true);
      const session = await load(principal, request.params.id);
      const method: LinkMethod = request.body.method ?? 'pairing_code';
      if (!hasCapability(method === 'qr' ? 'session.link.qr' : 'session.link.pairing_code')) {
        throw new AppError('capability_unavailable');
      }
      await startLink(
        dbOf(),
        box,
        session,
        {
          method,
          ...(request.body.phone !== undefined ? { phone: request.body.phone } : {}),
          userId: principal.userId,
        },
        ctx.logger,
      );
      // The phone number is never written to the audit entry.
      await audit(request, principal, 'session.link_started', session, { method });
      const fresh = await load(principal, session.id);
      return reply
        .status(202)
        .send(await getLinkStatus(dbOf(), box, fresh, mayViewChallenge(principal)));
    },
  );

  r.get(
    '/sessions/:id/link',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: LinkStatusSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      const session = await load(principal, request.params.id);
      return getLinkStatus(dbOf(), box, session, mayViewChallenge(principal));
    },
  );

  r.delete(
    '/sessions/:id/link',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: LinkStatusSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:write', true);
      const session = await load(principal, request.params.id);
      await cancelLink(dbOf(), session);
      await audit(request, principal, 'session.link_cancelled', session);
      return getLinkStatus(dbOf(), box, await load(principal, session.id), false);
    },
  );

  r.post(
    '/sessions/:id/connect',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: GatewaySessionSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:write', true);
      const session = await load(principal, request.params.id);
      if (!session.linkedAt) throw new AppError('session_not_linked');
      if (
        session.desiredState === 'logout_requested' ||
        session.desiredState === 'delete_requested'
      ) {
        throw new AppError('validation_failed', { message: 'This session is being removed.' });
      }
      await dbOf()
        .update(sessions)
        .set({ desiredState: 'running', reconnectStreak: 0, updatedAt: new Date() })
        .where(eq(sessions.id, session.id));
      wake('sessions');
      await audit(request, principal, 'session.connect_requested', session);
      return toSessionDto(await load(principal, session.id));
    },
  );

  r.post(
    '/sessions/:id/disconnect',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: GatewaySessionSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      requireConfirmation(request, principal, 'session.disconnect', request.params.id);
      const session = await load(principal, request.params.id);
      if (!hasCapability('session.disconnect')) throw new AppError('capability_unavailable');
      if (session.desiredState === 'running') {
        await dbOf()
          .update(sessions)
          .set({ desiredState: 'stopped', updatedAt: new Date() })
          .where(eq(sessions.id, session.id));
        wake('sessions');
      }
      await audit(request, principal, 'session.disconnect_requested', session);
      return toSessionDto(await load(principal, session.id));
    },
  );

  r.post(
    '/sessions/:id/logout',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: GatewaySessionSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      requireConfirmation(request, principal, 'session.logout', request.params.id);
      const session = await load(principal, request.params.id);
      if (!hasCapability('session.logout')) throw new AppError('capability_unavailable');
      if (!session.linkedAt) throw new AppError('session_not_linked');
      await dbOf()
        .update(sessions)
        .set({ desiredState: 'logout_requested', updatedAt: new Date() })
        .where(eq(sessions.id, session.id));
      wake('sessions');
      await audit(request, principal, 'session.logout_requested', session);
      return toSessionDto(await load(principal, session.id));
    },
  );

  r.delete(
    '/sessions/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: DeleteResultSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      requireConfirmation(request, principal, 'session.delete', request.params.id);
      const session = await load(principal, request.params.id);
      await audit(request, principal, 'session.deleted', session);
      const idle =
        !session.linkedAt &&
        session.desiredState === 'stopped' &&
        ['created', 'logged_out', 'disconnected', 'error'].includes(session.status);
      if (idle) {
        await removeSessionChatMedia(ctx, principal.workspaceId, session.id);
        await dbOf().delete(sessions).where(eq(sessions.id, session.id));
        return { ok: true, pending: false };
      }
      // A linked or running session is logged out and stopped by the worker first.
      await dbOf()
        .update(sessions)
        .set({ desiredState: 'delete_requested', updatedAt: new Date() })
        .where(eq(sessions.id, session.id));
      wake('sessions');
      const until = Date.now() + DELETE_WAIT_MS;
      while (Date.now() < until) {
        await sleep(500);
        const left = await dbOf()
          .select({ id: sessions.id })
          .from(sessions)
          .where(eq(sessions.id, session.id))
          .limit(1);
        if (left.length === 0) return { ok: true, pending: false };
      }
      return { ok: true, pending: true };
    },
  );

  r.get(
    '/sessions/:id/events',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        querystring: SessionEventsQuerySchema,
        response: { 200: SessionEventsSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      const session = await load(principal, request.params.id);
      return listSessionEvents(
        dbOf(),
        principal.workspaceId,
        session.id,
        request.query.limit ?? 50,
      );
    },
  );
}
