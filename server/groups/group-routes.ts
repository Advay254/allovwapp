import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import {
  GroupLockBodySchema,
  GroupListSchema,
  GroupParamsSchema,
  GroupParticipantsBodySchema,
  GroupParticipantsResultSchema,
  GroupSchema,
  GroupTagBodySchema,
  IdParamsSchema,
  OkSchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { getSettings } from '../settings/settings-store.js';
import {
  changeParticipants,
  getGroup,
  listGroups,
  setGroupLocked,
  tagMembers,
} from './group-service.js';

const TagResultSchema = Type.Object({ messageId: Type.String(), mentioned: Type.Integer() });

export function registerGroupRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/sessions/:id/groups',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: GroupListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return { items: await listGroups(ctx, principal.workspaceId, request.params.id) };
    },
  );

  r.get(
    '/sessions/:id/groups/:groupId',
    { onRequest: guard, schema: { params: GroupParamsSchema, response: { 200: GroupSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return getGroup(ctx, principal.workspaceId, request.params.id, request.params.groupId);
    },
  );

  r.post(
    '/sessions/:id/groups/:groupId/participants',
    {
      onRequest: guard,
      schema: {
        params: GroupParamsSchema,
        body: GroupParticipantsBodySchema,
        response: { 200: GroupParticipantsResultSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const { action, numbers } = request.body;
      const results = await changeParticipants(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.params.groupId,
        action,
        numbers,
      );
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: `group.member_${action}`,
          targetType: 'session',
          targetId: request.params.id,
          metadata: {
            actor: principal.actor,
            group: request.params.groupId,
            count: numbers.length,
            succeeded: results.filter((x) => x.ok).length,
          },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { results };
    },
  );

  r.post(
    '/sessions/:id/groups/:groupId/lock',
    {
      onRequest: guard,
      schema: {
        params: GroupParamsSchema,
        body: GroupLockBodySchema,
        response: { 200: OkSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      await setGroupLocked(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.params.groupId,
        request.body.announce,
      );
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: request.body.announce ? 'group.locked' : 'group.unlocked',
          targetType: 'session',
          targetId: request.params.id,
          metadata: { actor: principal.actor, group: request.params.groupId },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { ok: true };
    },
  );

  r.post(
    '/sessions/:id/groups/:groupId/tag',
    {
      onRequest: guard,
      schema: {
        params: GroupParamsSchema,
        body: GroupTagBodySchema,
        response: { 202: TagResultSchema },
      },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const settings = await getSettings(ctx).forWorkspace(principal.workspaceId);
      enforce(
        reply,
        limiter.hit(`send:${request.params.id}`, settings.security.sessionSendPerMinute),
      );
      const result = await tagMembers(
        ctx,
        ctx.database.db,
        principal.workspaceId,
        request.params.id,
        request.params.groupId,
        request.body.text ?? '',
        request.body.adminsOnly === true,
      );
      return reply.status(202).send(result);
    },
  );
}
