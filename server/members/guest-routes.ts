import type { FastifyInstance } from 'fastify';
import { Type } from '@sinclair/typebox';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { IdParamsSchema, OkSchema, SESSION_TTL_SECONDS } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { tooManyAttempts } from '../auth/auth-audit.js';
import { guestCookieName, createSession } from '../auth/auth-session.js';
import {
  clearFailures,
  recordFailure,
  secondsBlocked,
  throttleKeys,
} from '../auth/auth-throttle.js';
import { authenticatePrincipal, requirePrincipal } from '../http/principal.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import {
  capSessionToInvite,
  createGuestInvite,
  findLiveInvite,
  listGuests,
  revokeGuest,
} from './guest-service.js';

const DURATIONS = { '1h': 3_600_000, '1d': 86_400_000, '7d': 7 * 86_400_000 } as const;
const InviteBody = Type.Object({
  label: Type.String({ minLength: 1, maxLength: 60 }),
  expiry: Type.Union([
    Type.Literal('1h'),
    Type.Literal('1d'),
    Type.Literal('7d'),
    Type.Literal('custom'),
  ]),
  /** Minutes, used only when expiry is custom. Up to 30 days. */
  customMinutes: Type.Optional(Type.Integer({ minimum: 5, maximum: 43_200 })),
});
const GuestItem = Type.Object({
  id: Type.String(),
  label: Type.String(),
  createdBy: Type.Union([Type.String(), Type.Null()]),
  expiresAt: Type.String(),
  lastSeenAt: Type.Union([Type.String(), Type.Null()]),
  status: Type.Union([Type.Literal('active'), Type.Literal('expired'), Type.Literal('revoked')]),
});
const InviteResult = Type.Object({
  id: Type.String(),
  code: Type.String(),
  expiresAt: Type.String(),
});
const GuestSession = Type.Object({
  csrfSecret: Type.String(),
  expiresAt: Type.String(),
  label: Type.String(),
});
const CodeBody = Type.Object({ code: Type.String({ minLength: 1, maxLength: 200 }) });

/** Guests are invited and revoked by owners and admins only. A guest signs in with a one-time code. */
export function registerGuestRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const cookie = guestCookieName(ctx.config.secureCookies);

  const manager = (request: Parameters<typeof requirePrincipal>[0]) => {
    const p = requirePrincipal(request);
    if (p.kind !== 'user' || !p.userId || (p.role !== 'owner' && p.role !== 'admin')) {
      throw new AppError('forbidden');
    }
    return p;
  };
  const audit = (
    request: Parameters<typeof requirePrincipal>[0],
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ) => {
    const p = requirePrincipal(request);
    return recordAudit(
      ctx.database.db,
      {
        workspaceId: p.workspaceId,
        actorUserId: p.userId,
        action,
        targetType: 'guest',
        targetId,
        metadata: { actor: p.actor, ...metadata },
        requestId: request.id,
        ip: request.ip,
      },
      request.log,
    );
  };

  r.get(
    '/members/guests',
    {
      onRequest: guard,
      schema: { response: { 200: Type.Object({ items: Type.Array(GuestItem) }) } },
    },
    async (request) => {
      const p = manager(request);
      return { items: await listGuests(ctx.database.db, p.workspaceId) };
    },
  );

  r.post(
    '/members/guests',
    { onRequest: guard, schema: { body: InviteBody, response: { 200: InviteResult } } },
    async (request) => {
      const p = manager(request);
      const body = request.body;
      const durationMs =
        body.expiry === 'custom' ? (body.customMinutes ?? 0) * 60_000 : DURATIONS[body.expiry];
      const made = await createGuestInvite(ctx.database.db, {
        workspaceId: p.workspaceId,
        createdBy: p.userId ?? '',
        label: body.label,
        durationMs,
      });
      await audit(request, 'guest.invited', made.id, {
        label: body.label,
        expiresAt: made.expiresAt,
      });
      // The code is shown once. Only its hash is stored.
      return { id: made.id, code: made.code, expiresAt: made.expiresAt.toISOString() };
    },
  );

  r.delete(
    '/members/guests/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: OkSchema } } },
    async (request) => {
      const p = manager(request);
      const label = await revokeGuest(ctx.database.db, p.workspaceId, request.params.id);
      await audit(request, 'guest.revoked', request.params.id, { label });
      return { ok: true };
    },
  );

  // Public: the code is the credential. Wrong codes count against the address and lock it out.
  r.post(
    '/auth/guest',
    { schema: { body: CodeBody, response: { 200: GuestSession } } },
    async (request, reply) => {
      enforce(
        reply,
        limiter.hit(`signin:${request.ip}`, getSettings(ctx).instance().security.signInPerMinute),
      );
      const db = ctx.database.db;
      const keys = throttleKeys(ctx.config.encryptionKey, request.ip, 'guest-code');
      const waiting = await secondsBlocked(db, keys);
      if (waiting > 0) throw tooManyAttempts(waiting);
      const invite = await findLiveInvite(db, request.body.code.trim());
      if (!invite) {
        const wait = await recordFailure(db, keys);
        if (wait > 0) throw tooManyAttempts(wait);
        throw new AppError('invalid_credentials');
      }
      await clearFailures(db, keys);
      const { token, session } = await createSession(db, {
        userId: invite.userId,
        ip: request.ip,
        userAgent: request.headers['user-agent'],
      });
      const expiresAt = await capSessionToInvite(db, session.id, invite, session.expiresAt);
      reply.setCookie(cookie, token, {
        path: '/',
        httpOnly: true,
        secure: ctx.config.secureCookies,
        sameSite: 'lax',
        maxAge: Math.min(SESSION_TTL_SECONDS, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)),
      });
      await recordAudit(
        db,
        {
          workspaceId: invite.workspaceId,
          actorUserId: invite.userId,
          action: 'guest.signed_in',
          targetType: 'guest',
          targetId: invite.id,
          metadata: { label: invite.label },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return {
        csrfSecret: session.csrfSecret,
        expiresAt: expiresAt.toISOString(),
        label: invite.label,
      };
    },
  );
}
