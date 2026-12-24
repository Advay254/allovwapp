import { Type } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import {
  FlowCreateSchema,
  FlowDependentsSchema,
  FlowDetailSchema,
  FlowExportSchema,
  FlowListSchema,
  FlowUpdateSchema,
  flowNodeSchema,
  IdParamsSchema,
} from '@allov/shared';
import { auditSource } from '../audit/audit-service.js';
import type { Principal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { createFlow, getFlow, listFlows, updateFlow, type FlowState } from './flow-service.js';
import { dependentsOf, exportFlow } from './flow-service-lifecycle.js';
import { flowRouteKit } from './flow-routes-kit.js';

const ListQuery = Type.Object({
  state: Type.Optional(
    Type.Union([
      Type.Literal('active'),
      Type.Literal('draft'),
      Type.Literal('archived'),
      Type.Literal('all'),
    ]),
  ),
});

/** Who made a change when no person did: the API key name and whether it came through MCP or the API. */
function viaOf(p: Principal): string | null {
  if (p.kind !== 'key') return null;
  const source = auditSource.getStore() === 'mcp' ? 'MCP' : 'API';
  return `${p.actor.replace(/^key:/, 'key: ')} via ${source}`.slice(0, 120);
}

export function registerFlowRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { r, guard, reader, writer, audit, tag } = flowRouteKit(app, ctx);
  r.get(
    '/flows',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'List flows',
        description:
          'Filter by state: active (published), draft, archived or all. Archived flows are hidden unless asked for.',
        querystring: ListQuery,
        response: { 200: FlowListSchema },
      },
    },
    async (request) => ({
      items: await listFlows(
        ctx,
        reader(request).workspaceId,
        (request.query.state ?? 'all') as FlowState,
      ),
    }),
  );

  r.post(
    '/flows',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Create a flow',
        body: FlowCreateSchema,
        response: { 201: FlowDetailSchema },
      },
    },
    async (request, reply) => {
      const p = writer(request);
      const flow = await createFlow(ctx, p.workspaceId, p.userId, viaOf(p), request.body);
      await audit(request, p, 'flow.created', flow.id, { name: flow.name });
      return reply.status(201).send(flow);
    },
  );

  r.post(
    '/flows/import',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Import a flow',
        description: 'Creates a draft from an exported flow. Exports hold no secrets.',
        body: FlowExportSchema,
        response: { 201: FlowDetailSchema },
      },
    },
    async (request, reply) => {
      const p = writer(request);
      const flow = await createFlow(ctx, p.workspaceId, p.userId, viaOf(p), {
        name: request.body.name,
        description: request.body.description,
        graph: request.body.graph,
      });
      await audit(request, p, 'flow.created', flow.id, { name: flow.name, imported: true });
      return reply.status(201).send(flow);
    },
  );

  r.get(
    '/flows/node-schema',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Fields of every flow node type',
        querystring: Type.Object({ type: Type.Optional(Type.String({ maxLength: 40 })) }),
      },
    },
    async (request) => {
      reader(request);
      return flowNodeSchema(request.query.type);
    },
  );

  r.get(
    '/flows/:id',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Read a flow',
        params: IdParamsSchema,
        response: { 200: FlowDetailSchema },
      },
    },
    async (request) => getFlow(ctx, reader(request).workspaceId, request.params.id),
  );

  r.get(
    '/flows/:id/export',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Export a flow as JSON',
        params: IdParamsSchema,
        response: { 200: FlowExportSchema },
      },
    },
    async (request) => exportFlow(ctx, reader(request).workspaceId, request.params.id),
  );

  r.get(
    '/flows/:id/dependents',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Flows that rely on this flow',
        description:
          'Flows that send error reports to it or call it. Archiving or unpublishing it affects them.',
        params: IdParamsSchema,
        response: { 200: FlowDependentsSchema },
      },
    },
    async (request) => dependentsOf(ctx, reader(request).workspaceId, request.params.id),
  );

  r.patch(
    '/flows/:id',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Update the draft',
        params: IdParamsSchema,
        body: FlowUpdateSchema,
        response: { 200: FlowDetailSchema },
      },
    },
    async (request) =>
      updateFlow(
        ctx,
        writer(request).workspaceId,
        request.params.id,
        request.body,
        viaOf(writer(request)),
      ),
  );
}
