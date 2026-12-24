import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { hasFile, serveMessageFile } from '../messages/message-media-serve.js';
import { getSettings } from '../settings/settings-store.js';
import { validMediaLink } from './media-link.js';

/**
 * The public end of a media link: GET /files/messages/<id>?exp=&sig=. No login. Anything wrong,
 * expired or altered answers 404, so a guess learns nothing.
 */
export function registerMediaLinkRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get<{ Params: { id: string }; Querystring: { exp?: string; sig?: string } }>(
    '/files/messages/:id',
    async (request, reply) => {
      enforce(
        reply,
        limiter.hit(
          `media-link:${request.ip}`,
          getSettings(ctx).instance().security.apiKeyPerMinute,
        ),
      );
      const { id } = request.params;
      const { exp, sig } = request.query;
      if (!validMediaLink(ctx.config, id, exp, sig)) throw new AppError('not_found');
      if (!ctx.database.isReady()) throw new AppError('database_unavailable');
      const rows = await ctx.database.db
        .select()
        .from(messages)
        .where(eq(messages.id, id))
        .limit(1);
      const row = rows[0];
      if (!row || !hasFile(row)) throw new AppError('not_found');
      const range = typeof request.headers.range === 'string' ? request.headers.range : undefined;
      return serveMessageFile(ctx, reply, row, range, { download: true });
    },
  );
}
