import { and, count, desc, eq, gte, isNotNull, sum } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { messages, sessionEvents, sessions, statuses, viewOnceCaptures } from '../db/schema.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';

const DAY_MS = 86_400_000;
const PERIODIC_WINDOW_S = 300;

/** Recorded file sizes and recorded drops. Nothing is listed from the bucket or estimated. */
export function registerInsightRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/insights', { onRequest: authenticatePrincipal(ctx) }, async (request) => {
    const principal = requirePrincipal(request);
    authorize(principal, 'messages:read', false);
    const ws = principal.workspaceId;
    const db = ctx.database.db;
    const [[chat], [status], [once]] = await Promise.all([
      db
        .select({ bytes: sum(messages.mediaSize), files: count() })
        .from(messages)
        .where(and(eq(messages.workspaceId, ws), isNotNull(messages.mediaKey))),
      db
        .select({ bytes: sum(statuses.size), files: count() })
        .from(statuses)
        .where(and(eq(statuses.workspaceId, ws), isNotNull(statuses.storageKey))),
      db
        .select({ bytes: sum(viewOnceCaptures.size), files: count() })
        .from(viewOnceCaptures)
        .where(and(eq(viewOnceCaptures.workspaceId, ws), isNotNull(viewOnceCaptures.storageKey))),
    ]);
    const storage = [
      { label: 'Chat media', row: chat },
      { label: 'Statuses', row: status },
      { label: 'View once', row: once },
    ].map(({ label, row }) => ({ label, bytes: Number(row?.bytes ?? 0), files: row?.files ?? 0 }));

    const list = await db
      .select({ id: sessions.id, name: sessions.name })
      .from(sessions)
      .where(eq(sessions.workspaceId, ws));
    const health = await Promise.all(
      list.map(async (session) => {
        const closes = await db
          .select()
          .from(sessionEvents)
          .where(
            and(
              eq(sessionEvents.sessionId, session.id),
              isNotNull(sessionEvents.socketUptimeSeconds),
              gte(sessionEvents.at, new Date(Date.now() - DAY_MS)),
            ),
          )
          .orderBy(desc(sessionEvents.at))
          .limit(100);
        const last = closes[0];
        const uptime = last?.socketUptimeSeconds ?? 0;
        const alike = closes.filter(
          (c) => Math.abs((c.socketUptimeSeconds ?? 0) - uptime) <= PERIODIC_WINDOW_S,
        ).length;
        return {
          ...session,
          drops: closes.length,
          lastReason: last?.reason ?? null,
          lastCode: last?.closeCode ?? null,
          periodicSeconds: last && alike >= 2 ? uptime : null,
        };
      }),
    );
    return { storage, health };
  });
}
