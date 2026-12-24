import { Type } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  FlowArchiveSchema,
  FlowDetailSchema,
  FlowPublishResultSchema,
  FlowTestResultSchema,
  FlowTestSchema,
  IdParamsSchema,
  OkSchema,
  WebhookTokenResultSchema,
} from '@allov/shared';
import { requireConfirmation, requireKeyConfirmation } from '../http/confirm-guard.js';
import { authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { touchWatch } from './flow-progress.js';
import { flowEngineOf } from './flow-index.js';
import { getFlow } from './flow-service.js';
import {
  archiveFlow,
  clearMemory,
  deleteFlow,
  duplicateFlow,
  publishFlow,
  regenerateWebhookToken,
  unarchiveFlow,
  unpublishFlow,
} from './flow-service-lifecycle.js';
import { testFlow } from './flow-service-run.js';
import { flowRouteKit } from './flow-routes-kit.js';

const Cleared = Type.Object({ removed: Type.Integer() });

export function registerFlowActionRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { r, guard, reader, writer, audit, tag } = flowRouteKit(app, ctx);
  r.post(
    '/flows/:id/publish',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Publish the draft',
        description:
          'Validates the draft, then makes it live. The secret address of a webhook trigger is returned once.',
        params: IdParamsSchema,
        response: { 200: FlowPublishResultSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const result = await publishFlow(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.published', request.params.id, {
        version: result.flow.version,
      });
      return result;
    },
  );

  r.post(
    '/flows/:id/unpublish',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Unpublish',
        params: IdParamsSchema,
        response: { 200: FlowDetailSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const flow = await unpublishFlow(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.unpublished', flow.id);
      return flow;
    },
  );

  r.post(
    '/flows/:id/archive',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Archive a flow',
        description:
          'A live flow is refused with 409 flow_is_live unless the body sends "unpublish": true. Runs in flight are cancelled. Archived flows never run.',
        params: IdParamsSchema,
        body: FlowArchiveSchema,
        response: { 200: FlowDetailSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const flow = await archiveFlow(
        ctx,
        p.workspaceId,
        request.params.id,
        request.body.unpublish === true,
      );
      await audit(request, p, 'flow.archived', flow.id, {
        unpublished: request.body.unpublish === true,
      });
      return flow;
    },
  );

  r.post(
    '/flows/:id/unarchive',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Unarchive a flow',
        description: 'The flow comes back as a draft. It is never published again on its own.',
        params: IdParamsSchema,
        response: { 200: FlowDetailSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const flow = await unarchiveFlow(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.unarchived', flow.id);
      return flow;
    },
  );

  r.post(
    '/flows/:id/duplicate',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Duplicate a flow',
        params: IdParamsSchema,
        response: { 201: FlowDetailSchema },
      },
    },
    async (request, reply) => {
      const p = writer(request);
      const flow = await duplicateFlow(ctx, p.workspaceId, p.userId, request.params.id);
      await audit(request, p, 'flow.created', flow.id, { copiedFrom: request.params.id });
      return reply.status(201).send(flow);
    },
  );

  // A person confirms with their password. A key with flows:write repeats the id as ?confirm=.
  // Either way the flow must be archived first.
  app.withTypeProvider<TypeBoxTypeProvider>().delete(
    '/flows/:id',
    {
      onRequest: guard,
      schema: { hide: true, params: IdParamsSchema, response: { 200: OkSchema } },
    },
    async (request) => {
      const p = requirePrincipal(request);
      if (p.kind === 'key') {
        authorize(p, 'flows:write', true);
        requireKeyConfirmation(request, request.params.id);
      } else {
        requireConfirmation(request, p, 'flow.delete', request.params.id);
      }
      const name = await deleteFlow(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.deleted', request.params.id, { name });
      return { ok: true as const };
    },
  );

  app.withTypeProvider<TypeBoxTypeProvider>().post(
    '/flows/:id/memory/clear',
    {
      onRequest: guard,
      schema: { hide: true, params: IdParamsSchema, response: { 200: Cleared } },
    },
    async (request) => {
      const p = requirePrincipal(request);
      requireConfirmation(request, p, 'flow.clear_memory', request.params.id);
      const removed = await clearMemory(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.memory_cleared', request.params.id, { removed });
      return { removed };
    },
  );

  r.post(
    '/flows/:id/webhook-token',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Make a new secret webhook address',
        description:
          'The old address stops working at once. The new secret is shown only in this answer.',
        params: IdParamsSchema,
        response: { 200: WebhookTokenResultSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const result = await regenerateWebhookToken(ctx, p.workspaceId, request.params.id);
      await audit(request, p, 'flow.webhook_token_regenerated', request.params.id);
      return result;
    },
  );

  r.post(
    '/flows/:id/test',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Run the draft with sample data',
        description:
          'Mode dry sends and writes nothing. Mode live does everything for real. The step results come back in the answer; they are stored only when the flow keeps test runs.',
        params: IdParamsSchema,
        body: FlowTestSchema,
        response: { 200: FlowTestResultSchema },
      },
    },
    async (request) => {
      const p = writer(request);
      const result = await testFlow(ctx, p.workspaceId, request.params.id, request.body);
      if (request.body.mode === 'live')
        await audit(request, p, 'flow.test_live', request.params.id, { status: result.status });
      return result;
    },
  );

  // An open editor calls this while it is on screen, so step notices are sent for this flow.
  app.withTypeProvider<TypeBoxTypeProvider>().post(
    '/flows/:id/watch',
    {
      onRequest: guard,
      schema: { hide: true, params: IdParamsSchema, response: { 200: OkSchema } },
    },
    async (request) => {
      const p = reader(request);
      await getFlow(ctx, p.workspaceId, request.params.id);
      flowEngineOf(ctx)?.watch(request.params.id);
      await touchWatch(ctx.database.db, request.params.id);
      return { ok: true as const };
    },
  );
}
