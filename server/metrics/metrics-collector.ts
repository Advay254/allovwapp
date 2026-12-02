import { sql } from 'drizzle-orm';
import { metricsHourly } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';

export const NO_SESSION = '00000000-0000-0000-0000-000000000000';

type Field =
  | 'sent'
  | 'received'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'webhooksOk'
  | 'webhooksFailed'
  | 'connectedSeconds';

const FLUSH_MS = 60_000;
const hourStart = (now: number): Date => new Date(Math.floor(now / 3_600_000) * 3_600_000);

/**
 * Counts events in memory and writes them to the hourly table in one batch a minute. Pages read
 * the table, so they never scan message rows. A restart can lose up to a minute of counts.
 */
export class MetricsCollector {
  private pending = new Map<
    string,
    { workspaceId: string; sessionId: string; hour: Date; counts: Partial<Record<Field, number>> }
  >();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly ctx: AppContext) {}

  add(workspaceId: string, sessionId: string | null, field: Field, amount = 1): void {
    const hour = hourStart(Date.now());
    const session = sessionId ?? NO_SESSION;
    const key = `${workspaceId}|${session}|${hour.getTime()}`;
    let entry = this.pending.get(key);
    if (!entry) {
      entry = { workspaceId, sessionId: session, hour, counts: {} };
      this.pending.set(key, entry);
    }
    entry.counts[field] = (entry.counts[field] ?? 0) + amount;
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, FLUSH_MS);
      this.timer.unref();
    }
  }

  async flush(): Promise<void> {
    if (this.pending.size === 0 || !this.ctx.database.isReady()) return;
    const batch = [...this.pending.values()];
    this.pending = new Map();
    const rows = batch.map((entry) => ({
      workspaceId: entry.workspaceId,
      sessionId: entry.sessionId,
      hour: entry.hour,
      sent: entry.counts.sent ?? 0,
      received: entry.counts.received ?? 0,
      delivered: entry.counts.delivered ?? 0,
      read: entry.counts.read ?? 0,
      failed: entry.counts.failed ?? 0,
      webhooksOk: entry.counts.webhooksOk ?? 0,
      webhooksFailed: entry.counts.webhooksFailed ?? 0,
      connectedSeconds: entry.counts.connectedSeconds ?? 0,
    }));
    try {
      await this.ctx.database.db
        .insert(metricsHourly)
        .values(rows)
        .onConflictDoUpdate({
          target: [metricsHourly.workspaceId, metricsHourly.sessionId, metricsHourly.hour],
          set: {
            sent: sql`${metricsHourly.sent} + excluded.sent`,
            received: sql`${metricsHourly.received} + excluded.received`,
            delivered: sql`${metricsHourly.delivered} + excluded.delivered`,
            read: sql`${metricsHourly.read} + excluded.read`,
            failed: sql`${metricsHourly.failed} + excluded.failed`,
            webhooksOk: sql`${metricsHourly.webhooksOk} + excluded.webhooks_ok`,
            webhooksFailed: sql`${metricsHourly.webhooksFailed} + excluded.webhooks_failed`,
            connectedSeconds: sql`${metricsHourly.connectedSeconds} + excluded.connected_seconds`,
          },
        });
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Could not save the hourly counters');
    }
  }
}

const collectors = new WeakMap<AppContext, MetricsCollector>();

export function getMetrics(ctx: AppContext): MetricsCollector {
  let collector = collectors.get(ctx);
  if (!collector) {
    collector = new MetricsCollector(ctx);
    collectors.set(ctx, collector);
  }
  return collector;
}

/** Hourly counters are tiny, so they are kept for over a year. */
export async function pruneMetrics(ctx: AppContext): Promise<void> {
  await ctx.database.db
    .delete(metricsHourly)
    .where(sql`${metricsHourly.hour} < now() - interval '400 days'`);
}
