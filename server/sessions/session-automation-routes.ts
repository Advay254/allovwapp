import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { AutomationSchema, IdParamsSchema } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { getAutomation, setAutomation } from './session-automation.js';
import { getSessionRow } from './session-service.js';

export function registerAutomationRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/sessions/:id/automation',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: AutomationSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:read', false);
      const session = await getSessionRow(
        ctx.database.db,
        principal.workspaceId,
        request.params.id,
      );
      return getAutomation(ctx.database.db, session.id);
    },
  );

  r.put(
    '/sessions/:id/automation',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: AutomationSchema,
        response: { 200: AutomationSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'sessions:write', true);
      const session = await getSessionRow(
        ctx.database.db,
        principal.workspaceId,
        request.params.id,
      );
      const saved = await setAutomation(ctx.database.db, session.id, request.body);
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'session.automation_updated',
          targetType: 'session',
          targetId: session.id,
          metadata: { actor: principal.actor },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return saved;
    },
  );
}
