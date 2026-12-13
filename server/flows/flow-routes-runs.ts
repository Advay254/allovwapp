import { Type } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import {
  FlowProgressSchema,
  FlowsOverviewSchema,
  FlowExecutionDetailSchema,
  FlowExecutionListSchema,
  IdParamsSchema,
} from '@allov/shared';
import type { AppContext } from '../lib/context.js';
import { getFlow } from './flow-service.js';
import { getExecution, linkedRuns, listExecutions } from './flow-service-run.js';
import { flowsOverview } from './flow-overview.js';
import { readProgress } from './flow-progress.js';
import { flowRouteKit } from './flow-routes-kit.js';

const ExecParams = Type.Object({
  id: Type.String({ format: 'uuid' }),
  executionId: Type.String({ format: 'uuid' }),
});
const ExecQuery = Type.Object({
  kind: Type.Optional(
    Type.Union([Type.Literal('success'), Type.Literal('failed'), Type.Literal('test')]),
  ),
});

export function registerFlowRunRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { r, guard, reader, tag } = flowRouteKit(app, ctx);
  r.get(
    '/flows/:id/executions',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'List saved executions',
        description: 'Up to 6 per kind, newest first. Only kinds the flow keeps are stored.',
        params: IdParamsSchema,
        querystring: ExecQuery,
        response: { 200: FlowExecutionListSchema },
      },
    },
    async (request) => {
      const p = reader(request);
      await getFlow(ctx, p.workspaceId, request.params.id);
      const rows = await listExecutions(
        ctx.database.db,
        p.workspaceId,
        request.params.id,
        request.query.kind,
      );
      return {
        items: rows.map((x) => ({
          ...x,
          kind: x.kind as 'success' | 'failed' | 'test',
          startedAt: x.startedAt.toISOString(),
        })),
      };
    },
  );

  r.get(
    '/flows/:id/executions/:executionId',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Read one saved execution',
        params: ExecParams,
        response: { 200: FlowExecutionDetailSchema },
      },
    },
    async (request) => {
      const p = reader(request);
      const x = await getExecution(
        ctx.database.db,
        p.workspaceId,
        request.params.id,
        request.params.executionId,
      );
      return {
        id: x.id,
        flowId: x.flowId,
        kind: x.kind as 'success' | 'failed' | 'test',
        status: x.status,
        triggerLabel: x.triggerLabel,
        startedAt: x.startedAt.toISOString(),
        durationMs: x.durationMs,
        errorMessage: x.errorMessage,
        light: x.detail['light'] === true,
        failedStep: typeof x.detail['failedStep'] === 'string' ? x.detail['failedStep'] : null,
        detail: x.detail,
        ...(await linkedRuns(ctx.database.db, p.workspaceId, x)),
      };
    },
  );

  r.get(
    '/flows/:id/progress',
    {
      onRequest: guard,
      schema: {
        hide: true,
        params: IdParamsSchema,
        response: { 200: FlowProgressSchema },
      },
    },
    async (request) => {
      const p = reader(request);
      await getFlow(ctx, p.workspaceId, request.params.id);
      return readProgress(ctx.database.db, p.workspaceId, request.params.id);
    },
  );

  r.get(
    '/flows/overview',
    {
      onRequest: guard,
      schema: { hide: true, response: { 200: FlowsOverviewSchema } },
    },
    async (request) => flowsOverview(ctx.database.db, reader(request).workspaceId),
  );
}
