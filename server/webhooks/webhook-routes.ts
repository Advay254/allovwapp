import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  DeliveryListQuerySchema,
  DeliveryDetailSchema,
  DeliveryListSchema,
  DeliverySchema,
  IdParamsSchema,
  OkSchema,
  WebhookCreateBodySchema,
  WebhookEndpointCreatedSchema,
  WebhookEndpointListSchema,
  WebhookEndpointSchema,
  WebhookUpdateBodySchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { requireConfirmation, requireKeyConfirmation } from '../http/confirm-guard.js';
import {
  authenticatePrincipal,
  authorize,
  requirePrincipal,
  type Principal,
} from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import type { CryptoBox } from '../lib/crypto-box.js';
import { getSessionRow } from '../sessions/session-service.js';
import {
  createEndpoint,
  deleteEndpoint,
  getDelivery,
  hostOf,
  listDeliveries,
  listEndpoints,
  queueTestDelivery,
  replayDelivery,
  updateEndpoint,
} from './webhook-service.js';

export function registerWebhookRoutes(app: FastifyInstance, ctx: AppContext, box: CryptoBox): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  // The database connects in the background, so it is read when a request arrives.
  const dbOf = () => ctx.database.db;
  const requireHttps = ctx.config.secureCookies;

  const audit = (
    request: FastifyRequest,
    principal: Principal,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ) =>
    recordAudit(
      dbOf(),
      {
        workspaceId: principal.workspaceId,
        actorUserId: principal.userId,
        action,
        targetType: 'webhook',
        targetId,
        metadata: { actor: principal.actor, ...metadata },
        requestId: request.id,
        ip: request.ip,
      },
      request.log,
    );

  // A session filter must point at a session of this workspace.
  const checkedSession = async (workspaceId: string, id: string | null | undefined) => {
    if (!id) return undefined;
    return (await getSessionRow(dbOf(), workspaceId, id)).id;
  };

  r.post(
    '/webhooks',
    {
      onRequest: guard,
      schema: { body: WebhookCreateBodySchema, response: { 201: WebhookEndpointCreatedSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', true);
      const created = await createEndpoint(dbOf(), box, {
        workspaceId: principal.workspaceId,
        userId: principal.userId,
        url: request.body.url,
        events: request.body.events,
        sessionId: await checkedSession(principal.workspaceId, request.body.sessionId),
        requireHttps,
      });
      await audit(request, principal, 'webhook.created', created.endpoint.id, {
        host: hostOf(created.endpoint.url),
        events: created.endpoint.events,
      });
      return reply.status(201).send(created);
    },
  );

  r.get(
    '/webhooks',
    { onRequest: guard, schema: { response: { 200: WebhookEndpointListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', false);
      return { items: await listEndpoints(dbOf(), principal.workspaceId) };
    },
  );

  r.get(
    '/webhooks/deliveries',
    {
      onRequest: guard,
      schema: { querystring: DeliveryListQuerySchema, response: { 200: DeliveryListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', false);
      return {
        items: await listDeliveries(dbOf(), principal.workspaceId, {
          ...(request.query.endpointId ? { endpointId: request.query.endpointId } : {}),
          ...(request.query.status ? { status: request.query.status } : {}),
          limit: request.query.limit ?? 50,
        }),
      };
    },
  );

  r.get(
    '/webhooks/deliveries/:id',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: DeliveryDetailSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', false);
      return getDelivery(dbOf(), principal.workspaceId, request.params.id);
    },
  );

  r.post(
    '/webhooks/:id/test',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: DeliverySchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', true);
      const delivery = await queueTestDelivery(dbOf(), principal.workspaceId, request.params.id);
      await audit(request, principal, 'webhook.tested', delivery.endpointId, {});
      return delivery;
    },
  );

  r.post(
    '/webhooks/deliveries/:id/replay',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: DeliverySchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', true);
      const delivery = await replayDelivery(dbOf(), principal.workspaceId, request.params.id);
      await audit(request, principal, 'webhook.replayed', delivery.endpointId, {
        eventType: delivery.eventType,
      });
      return delivery;
    },
  );

  r.patch(
    '/webhooks/:id',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: WebhookUpdateBodySchema,
        response: { 200: WebhookEndpointSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'webhooks:manage', true);
      const endpoint = await updateEndpoint(
        dbOf(),
        principal.workspaceId,
        request.params.id,
        {
          ...(request.body.url !== undefined ? { url: request.body.url } : {}),
          ...(request.body.events ? { events: request.body.events } : {}),
          ...(request.body.active !== undefined ? { active: request.body.active } : {}),
          ...(request.body.sessionId !== undefined
            ? {
                sessionId:
                  (await checkedSession(principal.workspaceId, request.body.sessionId)) ?? null,
              }
            : {}),
        },
        requireHttps,
      );
      await audit(request, principal, 'webhook.updated', endpoint.id, {
        host: hostOf(endpoint.url),
        active: endpoint.active,
      });
      return endpoint;
    },
  );

  r.delete(
    '/webhooks/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: OkSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind === 'key') {
        authorize(principal, 'webhooks:manage', true);
        requireKeyConfirmation(request, request.params.id);
      } else {
        requireConfirmation(request, principal, 'webhook.delete', request.params.id);
      }
      const host = await deleteEndpoint(dbOf(), principal.workspaceId, request.params.id);
      await audit(request, principal, 'webhook.deleted', request.params.id, { host });
      return { ok: true };
    },
  );
}
