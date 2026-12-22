import type { FastifyInstance } from 'fastify';
import { Type } from '@sinclair/typebox';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { IdParamsSchema, OkSchema } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { authenticatePrincipal, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSessionRow } from '../sessions/session-service.js';
import {
  countKept,
  purgeKept,
  sessionKeepChoice,
  setSessionKeepChoice,
} from './message-deleted.js';

/** Counting and removing kept deleted messages, and the per-session choice. */
export function registerDeletedRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const db = () => ctx.database.db;
  const manager = (request: Parameters<typeof requirePrincipal>[0]) => {
    const p = requirePrincipal(request);
    if (p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin')) {
      throw new AppError('forbidden');
    }
    return p;
  };

  r.get(
    '/messages/deleted/count',
    { onRequest: guard, schema: { response: { 200: Type.Object({ count: Type.Number() }) } } },
    async (request) => {
      const p = manager(request);
      return { count: await countKept(db(), p.workspaceId) };
    },
  );

  r.post(
    '/messages/deleted/purge',
    { onRequest: guard, schema: { response: { 200: Type.Object({ removed: Type.Number() }) } } },
    async (request) => {
      const p = manager(request);
      const removed = await purgeKept(ctx, p.workspaceId);
      await recordAudit(
        db(),
        {
          workspaceId: p.workspaceId,
          actorUserId: p.userId,
          action: 'messages.deleted_purged',
          targetType: 'workspace',
          targetId: p.workspaceId,
          metadata: { actor: p.actor, removed },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { removed };
    },
  );

  const Choice = Type.Union([Type.Literal('inherit'), Type.Literal('on'), Type.Literal('off')]);
  r.get(
    '/sessions/:id/keep-deleted',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: Type.Object({ value: Choice }) } },
    },
    async (request) => {
      const p = requirePrincipal(request);
      const session = await getSessionRow(db(), p.workspaceId, request.params.id);
      return { value: await sessionKeepChoice(db(), session.id) };
    },
  );
  r.put(
    '/sessions/:id/keep-deleted',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: Type.Object({ value: Choice }),
        response: { 200: OkSchema },
      },
    },
    async (request) => {
      const p = manager(request);
      const session = await getSessionRow(db(), p.workspaceId, request.params.id);
      await setSessionKeepChoice(db(), session.id, request.body.value);
      return { ok: true };
    },
  );
}
