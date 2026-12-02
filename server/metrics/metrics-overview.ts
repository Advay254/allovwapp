import { and, eq, gte, sql } from 'drizzle-orm';
import type { Overview } from '@allov/shared';
import { listAudit } from '../audit/audit-service.js';
import { topChats } from '../chats/chat-store.js';
import type { Executor } from '../db/connection.js';
import { metricsHourly } from '../db/schema.js';
import { countQueued } from '../messages/message-store.js';
import { listApiKeys } from '../keys/apikey-service.js';
import { listSessionRows } from '../sessions/session-service.js';
import { listEndpoints } from '../webhooks/webhook-service.js';

/**
 * Everything the overview page shows, read from the hourly counters and a few small tables.
 * It never scans message rows. The one count on messages uses the partial queue index.
 */
export async function buildOverview(
  db: Executor,
  workspaceId: string,
  hours: number,
): Promise<Overview> {
  const since = new Date(Date.now() - hours * 3_600_000);
  const owned = and(eq(metricsHourly.workspaceId, workspaceId), gte(metricsHourly.hour, since));

  const [series, per, queued, ever, sessionRows, keys, endpoints, audit, top] = await Promise.all([
    db
      .select({
        hour: metricsHourly.hour,
        sent: sql<number>`sum(${metricsHourly.sent})::int`,
        received: sql<number>`sum(${metricsHourly.received})::int`,
      })
      .from(metricsHourly)
      .where(owned)
      .groupBy(metricsHourly.hour)
      .orderBy(metricsHourly.hour),
    db
      .select({
        sessionId: metricsHourly.sessionId,
        sent: sql<number>`sum(${metricsHourly.sent})::int`,
        received: sql<number>`sum(${metricsHourly.received})::int`,
        delivered: sql<number>`sum(${metricsHourly.delivered})::int`,
        read: sql<number>`sum(${metricsHourly.read})::int`,
        failed: sql<number>`sum(${metricsHourly.failed})::int`,
        webhooksOk: sql<number>`sum(${metricsHourly.webhooksOk})::int`,
        webhooksFailed: sql<number>`sum(${metricsHourly.webhooksFailed})::int`,
        connected: sql<number>`sum(${metricsHourly.connectedSeconds})::int`,
      })
      .from(metricsHourly)
      .where(owned)
      .groupBy(metricsHourly.sessionId),
    countQueued(db, workspaceId),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(metricsHourly)
      .where(and(eq(metricsHourly.workspaceId, workspaceId), sql`${metricsHourly.sent} > 0`))
      .limit(1),
    listSessionRows(db, workspaceId),
    listApiKeys(db, workspaceId),
    listEndpoints(db, workspaceId),
    listAudit(db, workspaceId, 1, 8),
    topChats(db, workspaceId, 5),
  ]);

  const total = (pick: (row: (typeof per)[number]) => number) =>
    per.reduce((sum, row) => sum + pick(row), 0);
  const now = Date.now();
  return {
    hours,
    totals: {
      sent: total((r) => r.sent),
      received: total((r) => r.received),
      failed: total((r) => r.failed),
      webhooksOk: total((r) => r.webhooksOk),
      webhooksFailed: total((r) => r.webhooksFailed),
    },
    series: series.map((row) => ({
      hour: row.hour.toISOString(),
      sent: row.sent,
      received: row.received,
    })),
    delivery: {
      queued,
      sent: total((r) => r.sent),
      delivered: total((r) => r.delivered),
      read: total((r) => r.read),
      failed: total((r) => r.failed),
    },
    sessions: sessionRows.map((session) => {
      const seconds = Math.min(
        hours * 3600,
        Math.max(60, (now - session.createdAt.getTime()) / 1000),
      );
      const connected = per.find((row) => row.sessionId === session.id)?.connected ?? 0;
      return {
        id: session.id,
        name: session.name,
        status: session.status,
        uptimePercent: session.linkedAt
          ? Math.min(100, Math.round((connected / seconds) * 1000) / 10)
          : null,
      };
    }),
    topChats: top,
    activity: audit.items.map((item) => ({
      id: item.id,
      action: item.action,
      actor: item.actor,
      createdAt: item.createdAt,
    })),
    checklist: {
      sessionCreated: sessionRows.length > 0,
      sessionLinked: sessionRows.some((session) => session.linkedAt !== null),
      apiKeyCreated: keys.some((key) => key.revokedAt === null),
      webhookCreated: endpoints.length > 0,
      messageSent: (ever[0]?.n ?? 0) > 0,
    },
  };
}
