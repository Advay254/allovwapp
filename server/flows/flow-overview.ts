import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { FlowsOverview } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowMetricsHourly, flows } from '../db/schema.js';
import { flowLastRuns } from '../db/schema-members.js';

/** Live flows, runs and failures in the last 24 hours, and the newest failure with its flow. */
export async function flowsOverview(db: Executor, workspaceId: string): Promise<FlowsOverview> {
  const live = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(flows)
    .where(
      and(
        eq(flows.workspaceId, workspaceId),
        isNotNull(flows.published),
        sql`${flows.archivedAt} is null`,
      ),
    );
  const totals = await db
    .select({
      started: sql<number>`coalesce(sum(${flowMetricsHourly.started}), 0)::int`,
      failed: sql<number>`coalesce(sum(${flowMetricsHourly.failed} + ${flowMetricsHourly.timedOut}), 0)::int`,
    })
    .from(flowMetricsHourly)
    .where(
      and(
        eq(flowMetricsHourly.workspaceId, workspaceId),
        sql`${flowMetricsHourly.hour} > now() - interval '24 hours'`,
      ),
    );
  const last = await db
    .select({
      flowId: flowLastRuns.flowId,
      name: flows.name,
      at: flowLastRuns.failedAt,
      message: flowLastRuns.failedMessage,
    })
    .from(flowLastRuns)
    .innerJoin(flows, eq(flows.id, flowLastRuns.flowId))
    .where(and(eq(flowLastRuns.workspaceId, workspaceId), isNotNull(flowLastRuns.failedAt)))
    .orderBy(desc(flowLastRuns.failedAt))
    .limit(1);
  const f = last[0];
  return {
    live: live[0]?.n ?? 0,
    runs24h: totals[0]?.started ?? 0,
    failed24h: totals[0]?.failed ?? 0,
    lastFailure:
      f && f.at
        ? { flowId: f.flowId, flowName: f.name, at: f.at.toISOString(), message: f.message }
        : null,
  };
}
