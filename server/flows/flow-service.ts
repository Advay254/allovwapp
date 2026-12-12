import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import {
  uniqueName,
  validateGraph,
  type FlowDetail,
  type FlowGraph,
  type FlowGraphBody,
  type FlowIssue,
  type FlowSettingsBody,
  type FlowSummary,
} from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flows } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import {
  asGraph,
  counts24h,
  getFlowRow,
  listFlowRows,
  extrasFor,
  NO_EXTRAS,
  toDetail,
  toSummary,
  triggerTypeOf,
  type FlowRow,
} from './flow-store.js';
import type { FlowSettingsRecord } from './flow-types.js';

/** Imported and templated graphs may reuse a name. Later ones become "Send message 2" and so on. */
function numberClashes(graph: FlowGraph): FlowGraph {
  const taken: string[] = [];
  const nodes = graph.nodes.map((n) => {
    const name = uniqueName(n.name, taken);
    taken.push(name);
    return name === n.name ? n : { ...n, name };
  });
  return { ...graph, nodes };
}

export const defaultGraph = (): FlowGraph => ({
  nodes: [
    {
      id: 'trigger',
      type: 'trigger.message',
      name: 'New message',
      position: { x: 0, y: 0 },
      config: { chatType: 'direct', senders: [], mode: 'any', value: '' },
    },
  ],
  edges: [],
});

async function callableIds(
  db: Executor,
  workspaceId: string,
  selfId: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ id: flows.id })
    .from(flows)
    .where(
      and(
        eq(flows.workspaceId, workspaceId),
        eq(flows.triggerType, 'trigger.called'),
        isNotNull(flows.published),
        ne(flows.id, selfId),
        sql`${flows.archivedAt} is null`,
      ),
    );
  return new Set(rows.map((r) => r.id));
}

export async function issuesFor(ctx: AppContext, row: FlowRow): Promise<FlowIssue[]> {
  const settings = await getSettings(ctx).forWorkspace(row.workspaceId);
  const issues = validateGraph(asGraph(row.draft), {
    maxNodes: settings.flows.maxNodes,
    callableFlowIds: await callableIds(ctx.database.db, row.workspaceId, row.id),
    selfId: row.id,
  });
  if (row.scope === 'session' && !row.sessionId) {
    issues.push({
      level: 'error',
      nodeId: null,
      message: 'This flow is limited to a session, but no session is chosen.',
    });
  }
  const errorFlow = (row.settings as FlowSettingsRecord).errorFlowId;
  if (errorFlow) {
    const target = await ctx.database.db
      .select({ t: flows.triggerType, p: flows.published })
      .from(flows)
      .where(and(eq(flows.id, errorFlow), eq(flows.workspaceId, row.workspaceId)))
      .limit(1);
    if (!target[0] || target[0].t !== 'trigger.error' || !target[0].p) {
      issues.push({
        level: 'warning',
        nodeId: null,
        message:
          'The chosen error flow is missing, unpublished or does not start with an Error trigger. Failures will not be reported.',
      });
    }
  }
  return issues;
}

export async function detail(ctx: AppContext, row: FlowRow): Promise<FlowDetail> {
  const counts = (await counts24h(ctx.database.db, [row.id])).get(row.id) ?? {
    started: 0,
    failed: 0,
  };
  const extras = (await extrasFor(ctx.database.db, [row])).get(row.id) ?? NO_EXTRAS;
  return toDetail(row, counts, await issuesFor(ctx, row), extras);
}

export type FlowState = 'active' | 'draft' | 'archived' | 'all';

export async function listFlows(
  ctx: AppContext,
  workspaceId: string,
  state: FlowState,
): Promise<FlowSummary[]> {
  const all = await listFlowRows(ctx.database.db, workspaceId, state === 'archived');
  const rows = all.filter((r) =>
    state === 'active' ? r.published !== null : state === 'draft' ? r.published === null : true,
  );
  const counts = await counts24h(
    ctx.database.db,
    rows.map((r) => r.id),
  );
  const extras = await extrasFor(ctx.database.db, rows);
  return rows.map((r) =>
    toSummary(r, counts.get(r.id) ?? { started: 0, failed: 0 }, extras.get(r.id) ?? NO_EXTRAS),
  );
}

export const getFlow = async (
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<FlowDetail> => detail(ctx, await getFlowRow(ctx.database.db, workspaceId, id));

export async function checkScope(
  db: Executor,
  workspaceId: string,
  scope: string,
  sessionId: string | null,
): Promise<void> {
  if (scope === 'session' && !sessionId) {
    throw new AppError('validation_failed', {
      message: 'Choose the session this flow is limited to.',
    });
  }
  if (sessionId) {
    const { getSessionRow } = await import('../sessions/session-service.js');
    await getSessionRow(db, workspaceId, sessionId);
  }
}

function sanitizeGraph(graph: FlowGraphBody, maxNodes: number): FlowGraph {
  if (graph.nodes.length > maxNodes) {
    throw new AppError('validation_failed', {
      message: `A flow can have ${maxNodes} steps at most.`,
    });
  }
  const ids = new Set(graph.nodes.map((n) => n.id));
  if (ids.size !== graph.nodes.length)
    throw new AppError('validation_failed', { message: 'Two steps share an id.' });
  if (JSON.stringify(graph).length > 1_000_000) {
    throw new AppError('validation_failed', { message: 'The flow is too large to save.' });
  }
  return graph as FlowGraph;
}

export async function createFlow(
  ctx: AppContext,
  workspaceId: string,
  userId: string | null,
  via: string | null,
  body: {
    name: string;
    description?: string | undefined;
    scope?: 'all' | 'session' | undefined;
    sessionId?: string | null | undefined;
    graph?: FlowGraphBody | undefined;
  },
): Promise<FlowDetail> {
  const db = ctx.database.db;
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  const scope = body.scope ?? 'all';
  await checkScope(db, workspaceId, scope, body.sessionId ?? null);
  const graph = body.graph
    ? numberClashes(sanitizeGraph(body.graph, settings.flows.maxNodes))
    : defaultGraph();
  const rows = await db
    .insert(flows)
    .values({
      workspaceId,
      name: body.name.trim(),
      description: body.description ?? '',
      scope,
      sessionId: scope === 'session' ? (body.sessionId ?? null) : null,
      draft: graph as unknown as Record<string, unknown>,
      triggerType: triggerTypeOf(graph),
      createdBy: userId,
      createdVia: via,
    })
    .returning();
  return detail(ctx, rows[0] as FlowRow);
}

export async function updateFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
  body: {
    name?: string | undefined;
    description?: string | undefined;
    scope?: 'all' | 'session' | undefined;
    sessionId?: string | null | undefined;
    graph?: FlowGraphBody | undefined;
    settings?: FlowSettingsBody | undefined;
  },
  via: string | null = null,
): Promise<FlowDetail> {
  const db = ctx.database.db;
  const row = await getFlowRow(db, workspaceId, id);
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  const scope = body.scope ?? (row.scope === 'session' ? 'session' : 'all');
  const sessionId =
    scope === 'session' ? (body.sessionId !== undefined ? body.sessionId : row.sessionId) : null;
  if (body.scope !== undefined || body.sessionId !== undefined)
    await checkScope(db, workspaceId, scope, sessionId);
  const graph = body.graph ? sanitizeGraph(body.graph, settings.flows.maxNodes) : undefined;
  if (
    body.settings?.timeoutMinutes &&
    body.settings.timeoutMinutes > settings.flows.maxTimeoutMinutes
  ) {
    throw new AppError('validation_failed', {
      message: `The run time limit cannot be more than ${settings.flows.maxTimeoutMinutes} minutes.`,
    });
  }
  if (body.settings?.errorFlowId) {
    const type = triggerTypeOf(graph ?? asGraph(row.draft));
    if (type === 'trigger.error') {
      throw new AppError('validation_failed', {
        message: 'A flow that starts with an Error trigger cannot report its own errors onward.',
      });
    }
    if (body.settings.errorFlowId === id)
      throw new AppError('validation_failed', {
        message: 'A flow cannot report errors to itself.',
      });
    const target = await db
      .select({ t: flows.triggerType, p: flows.published, a: flows.archivedAt })
      .from(flows)
      .where(and(eq(flows.id, body.settings.errorFlowId), eq(flows.workspaceId, workspaceId)))
      .limit(1);
    if (!target[0] || target[0].t !== 'trigger.error' || !target[0].p || target[0].a) {
      throw new AppError('validation_failed', {
        message: 'Choose a published flow that starts with an Error trigger.',
      });
    }
  }
  const rows = await db
    .update(flows)
    .set({
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      scope,
      sessionId,
      ...(graph
        ? { draft: graph as unknown as Record<string, unknown>, triggerType: triggerTypeOf(graph) }
        : {}),
      ...(body.settings ? { settings: { ...(row.settings as object), ...body.settings } } : {}),
      createdVia: via,
      updatedAt: new Date(),
    })
    .where(eq(flows.id, id))
    .returning();
  return detail(ctx, rows[0] as FlowRow);
}

/** Freezes the draft as the published copy. A flow with errors cannot be published. */
