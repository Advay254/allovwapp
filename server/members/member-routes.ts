import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  IdParamsSchema,
  MemberCreateBodySchema,
  MemberCreatedSchema,
  MemberListSchema,
  MemberPasswordResetSchema,
  MemberRoleBodySchema,
  MemberSchema,
  OkSchema,
  ProfileSchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { requireConfirmation } from '../http/confirm-guard.js';
import { authenticatePrincipal, requirePrincipal, type Principal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { bucketFor } from '../storage/storage-s3.js';
import { avatarKeyOf, dropAvatarFile, versionOf } from './avatar-service.js';
import { mayManageMembers } from './member-rules.js';
import {
  changeRole,
  createMember,
  getProfile,
  listMembers,
  removeMember,
  resetMemberPassword,
  setDisabled,
  type Actor,
  transferOwnership,
} from './member-service.js';

function manager(principal: Principal): Actor {
  if (principal.kind !== 'user' || !principal.userId || !mayManageMembers(principal.role)) {
    throw new AppError('forbidden');
  }
  return { userId: principal.userId, role: principal.role as Actor['role'] };
}

/** Members are managed by signed in owners and admins only. An API key never reaches these routes. */
export function registerMemberRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const db = () => ctx.database.db;
  const boot = ctx.config.adminUsername.toLowerCase();

  const audit = (
    request: FastifyRequest,
    p: Principal,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ) =>
    recordAudit(
      db(),
      {
        workspaceId: p.workspaceId,
        actorUserId: p.userId,
        action,
        targetType: 'member',
        targetId,
        metadata: { actor: p.actor, ...metadata },
        requestId: request.id,
        ip: request.ip,
      },
      request.log,
    );

  r.get(
    '/profile',
    { onRequest: guard, schema: { response: { 200: ProfileSchema } } },
    async (request) => {
      const p = requirePrincipal(request);
      if (p.kind !== 'user' || !p.userId) throw new AppError('dashboard_only');
      const profile = await getProfile(db(), p.workspaceId, p.userId);
      // A guest is a temporary viewer and has no photo.
      const photoStorage = p.role !== 'guest' && (await bucketFor(ctx, p.workspaceId)) !== null;
      const key = photoStorage ? await avatarKeyOf(ctx, p.userId) : null;
      return { ...profile, photoStorage, photoVersion: versionOf(key) };
    },
  );

  r.get(
    '/members',
    { onRequest: guard, schema: { response: { 200: MemberListSchema } } },
    async (request) => {
      const p = requirePrincipal(request);
      manager(p);
      return { items: await listMembers(db(), p.workspaceId) };
    },
  );

  r.post(
    '/members',
    {
      onRequest: guard,
      schema: { body: MemberCreateBodySchema, response: { 201: MemberCreatedSchema } },
    },
    async (request, reply) => {
      const p = requirePrincipal(request);
      const created = await createMember(db(), p.workspaceId, manager(p), request.body);
      await audit(request, p, 'member.created', created.member.id, {
        username: created.member.username,
        role: created.member.role,
      });
      return reply.status(201).send(created);
    },
  );

  r.patch(
    '/members/:id',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: MemberRoleBodySchema,
        response: { 200: MemberSchema },
      },
    },
    async (request) => {
      const p = requirePrincipal(request);
      const out = await changeRole(
        db(),
        p.workspaceId,
        manager(p),
        request.params.id,
        request.body.role,
        boot,
      );
      await audit(request, p, 'member.role_changed', out.member.id, {
        username: out.member.username,
        from: out.previousRole,
        to: out.member.role,
      });
      return out.member;
    },
  );

  for (const disabled of [true, false]) {
    r.post(
      `/members/:id/${disabled ? 'disable' : 'enable'}`,
      { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: MemberSchema } } },
      async (request) => {
        const p = requirePrincipal(request);
        const member = await setDisabled(
          db(),
          p.workspaceId,
          manager(p),
          request.params.id,
          disabled,
          boot,
        );
        await audit(request, p, disabled ? 'member.disabled' : 'member.enabled', member.id, {
          username: member.username,
        });
        return member;
      },
    );
  }

  r.post(
    '/members/:id/reset-password',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: MemberPasswordResetSchema } },
    },
    async (request) => {
      const p = requirePrincipal(request);
      const actor = manager(p);
      requireConfirmation(request, p, 'member.reset_password', request.params.id);
      const out = await resetMemberPassword(db(), p.workspaceId, actor, request.params.id, boot);
      await audit(request, p, 'member.password_reset', out.member.id, {
        username: out.member.username,
      });
      return out;
    },
  );

  r.post(
    '/members/:id/transfer-ownership',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: OkSchema } } },
    async (request) => {
      const p = requirePrincipal(request);
      const actor = manager(p);
      requireConfirmation(request, p, 'member.transfer_ownership', request.params.id);
      const target = await transferOwnership(db(), p.workspaceId, actor, request.params.id);
      await audit(request, p, 'member.ownership_transferred', target.id, {
        username: target.username,
      });
      return { ok: true };
    },
  );

  r.delete(
    '/members/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: OkSchema } } },
    async (request) => {
      const p = requirePrincipal(request);
      const actor = manager(p);
      requireConfirmation(request, p, 'member.remove', request.params.id);
      const photo = await avatarKeyOf(ctx, request.params.id);
      const removed = await removeMember(db(), p.workspaceId, actor, request.params.id, boot);
      // The account is gone, so its photo goes too.
      if ((await avatarKeyOf(ctx, request.params.id)) === null) {
        await dropAvatarFile(ctx, p.workspaceId, photo);
      }
      await audit(request, p, 'member.removed', removed.id, {
        username: removed.username,
        role: removed.role,
      });
      return { ok: true };
    },
  );
}
