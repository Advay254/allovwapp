import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FlowDetail, FlowGraph, FlowSettingsBody, FlowSummary } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowExecutions, flowMetricsHourly, flows, users } from '../db/schema.js';
import { flowLastRuns } from '../db/schema-members.js';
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

export interface FlowExtras {
  lastRun: FlowSummary['lastRun'];
  lastFailure: FlowSummary['lastFailure'];
  createdBy: string | null;
}

export const NO_EXTRAS: FlowExtras = { lastRun: null, lastFailure: null, createdBy: null };

/** The newest run and the creator's name for each flow given. One query each, never one per flow. */
export async function extrasFor(db: Executor, rows: FlowRow[]): Promise<Map<string, FlowExtras>> {
  const out = new Map<string, FlowExtras>();
  if (rows.length === 0) return out;
  const last = await db
    .select()
    .from(flowLastRuns)
    .where(
      inArray(
        flowLastRuns.flowId,
        rows.map((r) => r.id),
      ),
    );
  const failures = await db
    .selectDistinctOn([flowExecutions.flowId], {
      flowId: flowExecutions.flowId,
      at: flowExecutions.startedAt,
      message: flowExecutions.errorMessage,
      step: sql<string | null>`${flowExecutions.detail}->>'failedStep'`,
    })
    .from(flowExecutions)
    .where(
      and(
        eq(flowExecutions.kind, 'failed'),
        inArray(
          flowExecutions.flowId,
          rows.map((r) => r.id),
        ),
      ),
    )
    .orderBy(flowExecutions.flowId, desc(flowExecutions.startedAt));
  const failureOf = new Map(failures.map((f) => [f.flowId, f]));
  const creators = [...new Set(rows.map((r) => r.createdBy).filter((x): x is string => !!x))];
  const names = creators.length
    ? await db
        .select({ id: users.id, name: users.username })
        .from(users)
        .where(inArray(users.id, creators))
    : [];
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  const lastOf = new Map(last.map((l) => [l.flowId, l]));
  for (const r of rows) {
    const l = lastOf.get(r.id);
    out.set(r.id, {
      lastRun: l
        ? {
            at: l.lastAt.toISOString(),
            status: l.lastStatus === 'failed' ? 'failed' : 'succeeded',
            message: l.lastMessage,
          }
        : null,
      lastFailure: failureOf.has(r.id)
        ? {
            at: (failureOf.get(r.id)?.at ?? new Date()).toISOString(),
            step: failureOf.get(r.id)?.step ?? null,
            message: failureOf.get(r.id)?.message ?? null,
          }
        : null,
      // A key that changed the flow last is named. A person's edit shows the person.
      createdBy: r.createdVia ?? (r.createdBy ? (nameOf.get(r.createdBy) ?? null) : null),
    });
  }
  return out;
}

export function toSummary(
  row: FlowRow,
  counts: { started: number; failed: number },
  extras: FlowExtras = NO_EXTRAS,
): FlowSummary {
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
    lastRun: extras.lastRun,
    lastFailure: extras.lastFailure,
    createdBy: extras.createdBy,
  };
}

export function toDetail(
  row: FlowRow,
  counts: { started: number; failed: number },
  issues: FlowDetail['issues'],
  extras: FlowExtras = NO_EXTRAS,
): FlowDetail {
  return {
    ...toSummary(row, counts, extras),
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
