import { and, eq, sql } from 'drizzle-orm';
import { hasErrors, uniqueName, type FlowDetail, type FlowGraphBody } from '@allov/shared';
import { flows } from '../db/schema.js';
import { recordAudit } from '../audit/audit-service.js';
import { clearFlowMemory } from './flow-memory.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { flowEngineOf } from './flow-index.js';
import {
  asGraph,
  getFlowRow,
  hashToken,
  newWebhookToken,
  triggerTypeOf,
  type FlowRow,
} from './flow-store.js';
import type { FlowSettingsRecord } from './flow-types.js';
import { detail, issuesFor } from './flow-service.js';
export async function publishFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<{ flow: FlowDetail; webhookToken: string | null }> {
  const db = ctx.database.db;
  const row = await getFlowRow(db, workspaceId, id);
  if (row.archivedAt)
    throw new AppError('validation_failed', { message: 'Restore this flow before publishing it.' });
  const issues = await issuesFor(ctx, row);
  const first = issues.find((i) => i.level === 'error');
  if (hasErrors(issues) && first) throw new AppError('flow_invalid', { message: first.message });
  const graph = asGraph(row.draft);
  const type = triggerTypeOf(graph);
  let token: string | null = null;
  let hash = row.webhookTokenHash;
  if (type === 'trigger.webhook' && !hash) {
    token = newWebhookToken();
    hash = hashToken(token);
  }
  const rows = await db
    .update(flows)
    .set({
      published: row.draft,
      publishedAt: new Date(),
      version: row.version + 1,
      triggerType: type,
      webhookTokenHash: hash,
      updatedAt: new Date(),
    })
    .where(eq(flows.id, id))
    .returning();
  flowEngineOf(ctx)?.live.invalidate();
  return { flow: await detail(ctx, rows[0] as FlowRow), webhookToken: token };
}

export async function unpublishFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<FlowDetail> {
  await getFlowRow(ctx.database.db, workspaceId, id);
  const rows = await ctx.database.db
    .update(flows)
    .set({ published: null, publishedAt: null, updatedAt: new Date() })
    .where(eq(flows.id, id))
    .returning();
  const engine = flowEngineOf(ctx);
  engine?.live.invalidate();
  engine?.cancelFlow(id, 'The flow was unpublished.');
  await releaseErrorReports(ctx, workspaceId, id, 'unpublished');
  return detail(ctx, rows[0] as FlowRow);
}

/** Flows that rely on this one: they report errors to it, or call it. */
export async function dependentsOf(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<{
  errorReports: Array<{ id: string; name: string }>;
  callers: Array<{ id: string; name: string }>;
}> {
  const rows = await ctx.database.db
    .select()
    .from(flows)
    .where(and(eq(flows.workspaceId, workspaceId), sql`${flows.archivedAt} is null`));
  const errorReports = rows
    .filter((r) => (r.settings as FlowSettingsRecord).errorFlowId === id)
    .map((r) => ({ id: r.id, name: r.name }));
  const callers = rows
    .filter(
      (r) =>
        r.id !== id &&
        asGraph(r.published).nodes.some(
          (n) => n.type === 'action.run_flow' && n.config['flowId'] === id,
        ),
    )
    .map((r) => ({ id: r.id, name: r.name }));
  return { errorReports, callers };
}

/** Switches off error report on every flow that sent its reports to a flow that is going away. */
async function releaseErrorReports(
  ctx: AppContext,
  workspaceId: string,
  id: string,
  why: string,
): Promise<Array<{ id: string; name: string }>> {
  const { errorReports } = await dependentsOf(ctx, workspaceId, id);
  for (const f of errorReports) {
    const row = await getFlowRow(ctx.database.db, workspaceId, f.id);
    await ctx.database.db
      .update(flows)
      .set({ settings: { ...(row.settings as object), errorFlowId: null }, updatedAt: new Date() })
      .where(eq(flows.id, f.id));
    await recordAudit(
      ctx.database.db,
      {
        workspaceId,
        actorUserId: null,
        action: 'flow.error_report_off',
        targetType: 'flow',
        targetId: f.id,
        metadata: { reason: why, errorFlowId: id },
      },
      ctx.logger,
    );
  }
  return errorReports;
}

/**
 * Archives a flow. A live flow is refused unless the caller agrees to unpublish it, and then
 * the unpublish, the archive and the cancelling of runs in flight happen together.
 */
export async function archiveFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
  unpublish: boolean,
): Promise<FlowDetail> {
  const row = await getFlowRow(ctx.database.db, workspaceId, id);
  if (row.archivedAt) return detail(ctx, row);
  if (row.published && !unpublish) throw new AppError('flow_is_live');
  const rows = await ctx.database.db
    .update(flows)
    .set({ archivedAt: new Date(), published: null, publishedAt: null, updatedAt: new Date() })
    .where(eq(flows.id, id))
    .returning();
  const engine = flowEngineOf(ctx);
  engine?.live.invalidate();
  engine?.cancelFlow(id, 'The flow was archived.');
  await releaseErrorReports(ctx, workspaceId, id, 'archived');
  return detail(ctx, rows[0] as FlowRow);
}

/** Back from the archive as a draft. It is never published again on its own. */
export async function unarchiveFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<FlowDetail> {
  await getFlowRow(ctx.database.db, workspaceId, id);
  const rows = await ctx.database.db
    .update(flows)
    .set({ archivedAt: null, published: null, publishedAt: null, updatedAt: new Date() })
    .where(eq(flows.id, id))
    .returning();
  return detail(ctx, rows[0] as FlowRow);
}

export async function deleteFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<string> {
  const row = await getFlowRow(ctx.database.db, workspaceId, id);
  if (!row.archivedAt) throw new AppError('flow_not_archived');
  await releaseErrorReports(ctx, workspaceId, id, 'deleted');
  await ctx.database.db.delete(flows).where(eq(flows.id, id));
  flowEngineOf(ctx)?.live.invalidate();
  return row.name;
}

export async function clearMemory(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<number> {
  await getFlowRow(ctx.database.db, workspaceId, id);
  return clearFlowMemory(ctx.database.db, workspaceId, id);
}

export async function exportFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<{
  format: 'allov-flow';
  version: number;
  name: string;
  description: string;
  graph: FlowGraphBody;
}> {
  const row = await getFlowRow(ctx.database.db, workspaceId, id);
  // Only the draft graph and names. Secrets live in settings and are never part of a flow.
  return {
    format: 'allov-flow',
    version: 1,
    name: row.name,
    description: row.description,
    graph: asGraph(row.draft) as FlowGraphBody,
  };
}

export async function duplicateFlow(
  ctx: AppContext,
  workspaceId: string,
  userId: string | null,
  id: string,
): Promise<FlowDetail> {
  const db = ctx.database.db;
  const row = await getFlowRow(db, workspaceId, id);
  const names = (
    await db.select({ n: flows.name }).from(flows).where(eq(flows.workspaceId, workspaceId))
  ).map((r) => r.n);
  const rows = await db
    .insert(flows)
    .values({
      workspaceId,
      name: uniqueName(`${row.name} copy`, names),
      description: row.description,
      scope: row.scope,
      sessionId: row.sessionId,
      draft: row.draft,
      triggerType: row.triggerType,
      settings: row.settings,
      createdBy: userId,
    })
    .returning();
  return detail(ctx, rows[0] as FlowRow);
}

/** A new secret web address. The old one stops working at once. Shown only here. */
export async function regenerateWebhookToken(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<{ token: string; path: string }> {
  const row = await getFlowRow(ctx.database.db, workspaceId, id);
  if (triggerTypeOf(asGraph(row.draft)) !== 'trigger.webhook') {
    throw new AppError('validation_failed', {
      message: 'This flow does not start with a webhook.',
    });
  }
  const token = newWebhookToken();
  await ctx.database.db
    .update(flows)
    .set({ webhookTokenHash: hashToken(token), updatedAt: new Date() })
    .where(eq(flows.id, id));
  flowEngineOf(ctx)?.live.invalidate();
  return { token, path: `/hooks/flows/${id}/${token}` };
}
