import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FlowDetail, FlowGraph, FlowSettingsBody, FlowSummary } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowMetricsHourly, flows } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';

export type FlowRow = typeof flows.$inferSelect;

export const EMPTY_GRAPH: FlowGraph = { nodes: [], edges: [] };

export const asGraph = (value: unknown): FlowGraph =>
  value && typeof value === 'object' && Array.isArray((value as FlowGraph).nodes)
    ? (value as FlowGraph)
    : EMPTY_GRAPH;

export function triggerTypeOf(graph: FlowGraph): string | null {
  return graph.nodes.find((n) => n.type.startsWith('trigger.'))?.type ?? null;
}

export function toSummary(row: FlowRow, counts: { started: number; failed: number }): FlowSummary {
  const draft = JSON.stringify(row.draft);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scope: row.scope === 'session' ? 'session' : 'all',
    sessionId: row.sessionId,
    triggerType: triggerTypeOf(asGraph(row.draft)),
    published: row.published !== null,
    hasChanges: row.published === null || JSON.stringify(row.published) !== draft,
    archived: row.archivedAt !== null,
    version: row.version,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    started24h: counts.started,
    failed24h: counts.failed,
  };
}

export function toDetail(
  row: FlowRow,
  counts: { started: number; failed: number },
  issues: FlowDetail['issues'],
): FlowDetail {
  return {
    ...toSummary(row, counts),
    graph: asGraph(row.draft) as FlowDetail['graph'],
    settings: row.settings as FlowSettingsBody,
    hasWebhookToken: row.webhookTokenHash !== null,
    issues,
  };
}

export async function getFlowRow(db: Executor, workspaceId: string, id: string): Promise<FlowRow> {
  const rows = await db
    .select()
    .from(flows)
    .where(and(eq(flows.workspaceId, workspaceId), eq(flows.id, id)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

export async function listFlowRows(
  db: Executor,
  workspaceId: string,
  archived: boolean,
): Promise<FlowRow[]> {
  return db
    .select()
    .from(flows)
    .where(
      and(
        eq(flows.workspaceId, workspaceId),
        archived ? sql`${flows.archivedAt} is not null` : isNull(flows.archivedAt),
      ),
    )
    .orderBy(desc(flows.updatedAt))
    .limit(500);
}

/** Runs started and failed in the last 24 hours, for every flow given. */
export async function counts24h(
  db: Executor,
  ids: string[],
): Promise<Map<string, { started: number; failed: number }>> {
  const out = new Map<string, { started: number; failed: number }>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      flowId: flowMetricsHourly.flowId,
      started: sql<number>`coalesce(sum(${flowMetricsHourly.started}), 0)::int`,
      failed: sql<number>`coalesce(sum(${flowMetricsHourly.failed} + ${flowMetricsHourly.timedOut}), 0)::int`,
    })
    .from(flowMetricsHourly)
    .where(
      and(
        inArray(flowMetricsHourly.flowId, ids),
        sql`${flowMetricsHourly.hour} > now() - interval '24 hours'`,
      ),
    )
    .groupBy(flowMetricsHourly.flowId);
  for (const r of rows) out.set(r.flowId, { started: r.started, failed: r.failed });
  return out;
}

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export function newWebhookToken(): string {
  return randomBytes(24).toString('base64url');
}

export function tokenMatches(token: string, hash: string | null): boolean {
  if (!hash) return false;
  const a = Buffer.from(hashToken(token), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
