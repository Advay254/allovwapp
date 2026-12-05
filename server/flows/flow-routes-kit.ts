import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { recordAudit } from '../audit/audit-service.js';
import {
  authenticatePrincipal,
  authorize,
  requirePrincipal,
  type Principal,
} from '../http/principal.js';
import type { AppContext } from '../lib/context.js';

/** Shared helpers of the flow route files: the typed router, the guard, who may do what, and the audit helper. */
export function flowRouteKit(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const reader = (request: FastifyRequest): Principal => {
    const p = requirePrincipal(request);
    authorize(p, 'flows:read', false);
    return p;
  };
  const writer = (request: FastifyRequest): Principal => {
    const p = requirePrincipal(request);
    authorize(p, 'flows:write', true);
    return p;
  };
  const audit = (
    request: FastifyRequest,
    p: Principal,
    action: string,
    flowId: string,
    metadata: Record<string, unknown> = {},
  ) =>
    recordAudit(
      ctx.database.db,
      {
        workspaceId: p.workspaceId,
        actorUserId: p.userId,
        action,
        targetType: 'flow',
        targetId: flowId,
        metadata: { actor: p.actor, ...metadata },
        requestId: request.id,
        ip: request.ip,
      },
      request.log,
    );
  const tag = ['Flows'];
  return { app, ctx, r, guard, reader, writer, audit, tag };
}
