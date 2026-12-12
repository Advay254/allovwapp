import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  CaptureDiagnosticsSchema,
  IdParamsSchema,
  OkSchema,
  ViewOnceListQuerySchema,
  ViewOnceListSchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { diagnoseCapture } from '../system/capture-diagnostics.js';
import { bucketFor } from '../storage/storage-s3.js';
import { deleteViewOnce, getViewOnceRow, listViewOnce } from './view-once-service.js';

export function registerViewOnceRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/view-once',
    {
      onRequest: guard,
      schema: { querystring: ViewOnceListQuerySchema, response: { 200: ViewOnceListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return listViewOnce(ctx, principal.workspaceId, request.query);
    },
  );

  r.get(
    '/view-once/diagnostics',
    { onRequest: guard, schema: { response: { 200: CaptureDiagnosticsSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return diagnoseCapture(ctx, principal.workspaceId, 'view_once');
    },
  );

  // The saved file, served through this service so the bucket can stay private.
  r.get(
    '/view-once/:id/file',
    { onRequest: guard, schema: { params: IdParamsSchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const row = await getViewOnceRow(ctx.database.db, principal.workspaceId, request.params.id);
      const bucket = await bucketFor(ctx, principal.workspaceId);
      if (!row.storageKey || !bucket) throw new AppError('media_unavailable');
      const upstream = await bucket.get(row.storageKey).catch(() => {
        throw new AppError('media_unavailable');
      });
      if (!upstream.body) throw new AppError('media_unavailable');
      return reply
        .header(
          'content-type',
          (row.mimetype ?? 'application/octet-stream').split(';')[0] ?? 'application/octet-stream',
        )
        .header('cache-control', 'private, max-age=300')
        .header('x-content-type-options', 'nosniff')
        .send(Readable.fromWeb(upstream.body as never));
    },
  );

  r.delete(
    '/view-once/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: OkSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      await deleteViewOnce(ctx, principal.workspaceId, request.params.id);
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'view_once.deleted',
          targetType: 'view_once',
          targetId: request.params.id,
          metadata: { actor: principal.actor },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { ok: true };
    },
  );
}
