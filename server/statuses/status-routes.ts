import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  CaptureDiagnosticsSchema,
  IdParamsSchema,
  StatusListQuerySchema,
  StatusListSchema,
} from '@allov/shared';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { serveStored } from '../media/media-serve.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { bucketFor } from '../storage/storage-s3.js';
import { diagnoseCapture } from '../system/capture-diagnostics.js';
import { getStatusRow, listStatuses } from './status-service.js';

export function registerStatusRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/statuses',
    {
      onRequest: guard,
      schema: { querystring: StatusListQuerySchema, response: { 200: StatusListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const bucket = await bucketFor(ctx, principal.workspaceId);
      return listStatuses(
        ctx.database.db,
        principal.workspaceId,
        request.query.sessionId,
        bucket !== null,
      );
    },
  );

  r.get(
    '/statuses/diagnostics',
    { onRequest: guard, schema: { response: { 200: CaptureDiagnosticsSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return diagnoseCapture(ctx, principal.workspaceId, 'status');
    },
  );

  // The stored file, served through this service so the bucket can stay private.
  r.get(
    '/statuses/:id/file',
    { onRequest: guard, schema: { params: IdParamsSchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const row = await getStatusRow(ctx.database.db, principal.workspaceId, request.params.id);
      const bucket = await bucketFor(ctx, principal.workspaceId);
      if (!row.storageKey || !bucket) throw new AppError('media_unavailable');
      const served = await serveStored(reply, bucket, row.storageKey, {
        mimetype: row.mimetype,
        range: request.headers.range,
        cache: 'private, max-age=300',
      });
      if (!served) throw new AppError('media_unavailable');
      return reply;
    },
  );
}
