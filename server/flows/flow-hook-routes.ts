import { randomUUID } from 'node:crypto';
import { getSettings } from '../settings/settings-store.js';
import type { FastifyInstance } from 'fastify';
import { and, eq, isNotNull } from 'drizzle-orm';
import { flows } from '../db/schema.js';
import { limiter } from '../http/rate-limit.js';
import type { AppContext } from '../lib/context.js';
import { wake } from '../lib/wake.js';

import { enqueueJob } from './flow-queue.js';
import { tokenMatches } from './flow-store.js';
import { webhookTrigger } from './flow-triggers.js';

const MAX_BODY = 64 * 1024;
const UUID = /^[0-9a-fA-F-]{36}$/;

/**
 * The secret web address of a webhook flow: POST /hooks/flows/<flow id>/<token>. It answers
 * 404 for anything that is wrong, so a guess learns nothing. The run happens in the worker.
 */
export function registerFlowHookRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post<{ Params: { id: string; token: string } }>(
    '/hooks/flows/:id/:token',
    async (request, reply) => {
      const { id, token } = request.params;
      const notFound = () =>
        reply.status(404).send({
          error: {
            code: 'not_found',
            message: 'That item was not found.',
            requestId: request.id,
          },
        });
      if (!UUID.test(id) || token.length > 100 || !ctx.database.isReady()) return notFound();
      // Per address first, so one caller cannot use up a flow's limit or try tokens at speed.
      const byIp = limiter.hit(
        `flowhook-ip:${request.ip}`,
        getSettings(ctx).instance().security.apiKeyPerMinute,
      );
      const hit = byIp.allowed ? limiter.hit(`flowhook:${id}`, 120) : byIp;
      if (!hit.allowed) {
        reply.header('Retry-After', String(hit.resetSeconds));
        return reply.status(429).send({
          error: {
            code: 'rate_limited',
            message: 'Too many requests. Slow down and try again shortly.',
            requestId: request.id,
          },
        });
      }
      const rows = await ctx.database.db
        .select()
        .from(flows)
        .where(
          and(
            eq(flows.id, id),
            isNotNull(flows.published),
            eq(flows.triggerType, 'trigger.webhook'),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row || row.archivedAt || !tokenMatches(token, row.webhookTokenHash)) return notFound();
      const body: unknown = request.body ?? {};
      if (JSON.stringify(body).length > MAX_BODY) {
        return reply.status(413).send({
          error: {
            code: 'payload_too_large',
            message: 'The request is too large.',
            requestId: request.id,
          },
        });
      }
      const key = request.headers['idempotency-key'];
      const dedupe =
        typeof key === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(key)
          ? `hook:${key}`
          : `hook:${randomUUID()}`;
      const sessionId = row.scope === 'session' ? row.sessionId : null;
      const trigger = webhookTrigger(body, sessionId);
      const job = await enqueueJob(ctx.database.db, {
        workspaceId: row.workspaceId,
        flowId: row.id,
        dedupeKey: dedupe,
        sessionId,
        chatKey: null,
        payload: { trigger },
        claimBy: null,
      });
      if (job) {
        wake('flows');
      }
      return reply.status(202).send({ accepted: true, duplicate: job === null });
    },
  );
}
