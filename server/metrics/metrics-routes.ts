import { registerInsightRoutes } from './insights-routes.js';
import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { OverviewQuerySchema, OverviewSchema } from '@allov/shared';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { buildOverview } from './metrics-overview.js';

export function registerMetricsRoutes(app: FastifyInstance, ctx: AppContext): void {
  registerInsightRoutes(app, ctx);
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  r.get(
    '/overview',
    {
      onRequest: authenticatePrincipal(ctx),
      schema: { querystring: OverviewQuerySchema, response: { 200: OverviewSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return buildOverview(ctx.database.db, principal.workspaceId, request.query.hours ?? 24);
    },
  );
}
