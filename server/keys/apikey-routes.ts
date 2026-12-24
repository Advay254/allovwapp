import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  ApiKeyCreateBodySchema,
  ApiKeyCreatedSchema,
  ApiKeyListSchema,
  ApiKeySchema,
  IdParamsSchema,
  KEY_LIMITS,
  type ApiKeyScope,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { requireConfirmation, requireKeyConfirmation } from '../http/confirm-guard.js';
import {
  authenticatePrincipal,
  authorize,
  heldScopes,
  requirePrincipal,
  requireUserWriter,
  type Principal,
} from '../http/principal.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { createApiKey, getApiKeyRow, listApiKeys, revokeApiKey } from './apikey-service.js';

const DAY_MS = 86_400_000;

/** A key may only hand out what it holds itself, and never the right to manage keys. */
function assertGrantable(principal: Principal, wanted: readonly ApiKeyScope[]): void {
  if (wanted.includes('keys:manage')) {
    throw new AppError('insufficient_scope', {
      message: 'A key cannot create a key with the "keys:manage" scope.',
    });
  }
  const held = heldScopes(principal);
  const missing = wanted.find((scope) => !held.has(scope));
  if (missing) {
    throw new AppError('insufficient_scope', {
      message: `This API key does not have the "${missing}" scope, so it cannot grant it.`,
    });
  }
}

/** A key made by a key expires by default, and never later than the key that made it. */
function expiryFor(principal: Principal, days: number | undefined): Date | null {
  const byKey = principal.kind === 'key';
  const wanted = days ?? (byKey ? KEY_LIMITS.defaultExpiryDays : undefined);
  if (wanted === undefined) return null;
  const at = new Date(Date.now() + wanted * DAY_MS);
  const limit = principal.keyExpiresAt;
  return byKey && limit && limit < at ? limit : at;
}

/**
 * Key management: a signed in person who may write, or a key with keys:manage. Such a key can
 * only grant scopes it holds, never keys:manage, and can only revoke keys it created itself.
 */
export function registerApiKeyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/api-keys',
    { onRequest: guard, schema: { response: { 200: ApiKeyListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind === 'key') authorize(principal, 'keys:manage', false);
      return { items: await listApiKeys(ctx.database.db, principal.workspaceId) };
    },
  );

  r.post(
    '/api-keys',
    {
      onRequest: guard,
      schema: { body: ApiKeyCreateBodySchema, response: { 201: ApiKeyCreatedSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      if (principal.kind === 'key') {
        authorize(principal, 'keys:manage', true);
        enforce(reply, limiter.hit(`key-changes:${principal.keyId}`, KEY_LIMITS.changesPerMinute));
        assertGrantable(principal, request.body.scopes);
      } else {
        requireUserWriter(principal);
      }
      const db = ctx.database.db;
      const created = await createApiKey(db, {
        workspaceId: principal.workspaceId,
        userId: principal.userId,
        name: request.body.name,
        scopes: request.body.scopes,
        expiresAt: expiryFor(principal, request.body.expiresInDays),
        createdByKey: principal.keyId,
      });
      await recordAudit(
        db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'api_key.created',
          targetType: 'api_key',
          targetId: created.key.id,
          metadata: {
            actor: principal.actor,
            name: created.key.name,
            scopes: created.key.scopes,
            expiresAt: created.key.expiresAt,
          },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      reply.header('cache-control', 'no-store');
      return reply.status(201).send(created);
    },
  );

  r.delete(
    '/api-keys/:id',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: ApiKeySchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const db = ctx.database.db;
      const { id } = request.params;
      if (principal.kind === 'key') {
        authorize(principal, 'keys:manage', true);
        enforce(reply, limiter.hit(`key-changes:${principal.keyId}`, KEY_LIMITS.changesPerMinute));
        requireKeyConfirmation(request, id);
        const target = await getApiKeyRow(db, principal.workspaceId, id);
        if (target.createdByKey !== principal.keyId) {
          throw new AppError('forbidden', {
            message: 'A key can only revoke keys that it created itself.',
          });
        }
      } else {
        requireUserWriter(principal);
        requireConfirmation(request, principal, 'api_key.revoke', id);
      }
      const key = await revokeApiKey(db, principal.workspaceId, id);
      await recordAudit(
        db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'api_key.revoked',
          targetType: 'api_key',
          targetId: key.id,
          metadata: { actor: principal.actor, name: key.name },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return key;
    },
  );
}
