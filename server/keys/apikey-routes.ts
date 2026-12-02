import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  ApiKeyCreateBodySchema,
  ApiKeyCreatedSchema,
  ApiKeyListSchema,
  ApiKeySchema,
  IdParamsSchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { requireConfirmation } from '../http/confirm-guard.js';
import { authenticatePrincipal, requirePrincipal, requireUserWriter } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { createApiKey, listApiKeys, revokeApiKey } from './apikey-service.js';

/** Key management needs a signed in person. A key can never create or revoke keys. */
export function registerApiKeyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/api-keys',
    { onRequest: guard, schema: { response: { 200: ApiKeyListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind !== 'user') throw new AppError('forbidden');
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
      requireUserWriter(principal);
      const db = ctx.database.db;
      const created = await createApiKey(db, {
        workspaceId: principal.workspaceId,
        userId: principal.userId ?? '',
        name: request.body.name,
        scopes: request.body.scopes,
      });
      await recordAudit(
        db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'api_key.created',
          targetType: 'api_key',
          targetId: created.key.id,
          metadata: { actor: principal.actor, name: created.key.name, scopes: created.key.scopes },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return reply.status(201).send(created);
    },
  );

  r.delete(
    '/api-keys/:id',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: ApiKeySchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      requireUserWriter(principal);
      requireConfirmation(request, principal, 'api_key.revoke', request.params.id);
      const db = ctx.database.db;
      const key = await revokeApiKey(db, principal.workspaceId, request.params.id);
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
