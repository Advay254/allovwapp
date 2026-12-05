import { and, desc, eq, lt, notInArray, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { flowExecutions, flowMetricsHourly, flowRuns } from '../db/schema.js';
import { deleteInBatches } from '../lib/batch-delete.js';
import type { RunStatus, StepLog } from './flow-types.js';

export type ExecutionKind = 'success' | 'failed' | 'test';
const DETAIL_CAP = 200_000;

export interface ExecutionInput {
  workspaceId: string;
  flowId: string;
  kind: ExecutionKind;
  status: RunStatus;
  triggerLabel: string;
  sessionId: string | null;
  startedAt: Date;
  steps: StepLog[];
  trigger: unknown;
  message: string | null;
  returns: unknown;
}

/** Saved runs kept for each flow and kind. Fixed on purpose, so storage stays small. */
export const EXECUTIONS_PER_KIND = 6;

/** Stores a run and drops the oldest of the same kind past the limit, in one transaction. */
export async function saveExecution(db: Executor, input: ExecutionInput): Promise<string> {
  let steps = input.steps;
  let detail = JSON.stringify({ trigger: input.trigger, steps, returns: input.returns ?? null });
  if (detail.length > DETAIL_CAP) {
    steps = steps.map((s) => ({ ...s, output: s.output === null ? null : { truncated: true } }));
    detail = JSON.stringify({ trigger: input.trigger, steps, returns: null });
  }
  const finishedAt = new Date();
  return db.transaction(async (tx) => {
    const rows = await tx
      .insert(flowExecutions)
      .values({
        workspaceId: input.workspaceId,
        flowId: input.flowId,
        kind: input.kind,
        status: input.status,
        triggerLabel: input.triggerLabel.slice(0, 200),
        sessionId: input.sessionId,
        startedAt: input.startedAt,
        finishedAt,
        durationMs: finishedAt.getTime() - input.startedAt.getTime(),
        errorMessage: input.message ? input.message.slice(0, 500) : null,
        detail: JSON.parse(detail) as Record<string, unknown>,
      })
      .returning({ id: flowExecutions.id });
    const newest = await tx
      .select({ id: flowExecutions.id })
      .from(flowExecutions)
      .where(and(eq(flowExecutions.flowId, input.flowId), eq(flowExecutions.kind, input.kind)))
      .orderBy(desc(flowExecutions.startedAt))
      .limit(EXECUTIONS_PER_KIND);
    await tx.delete(flowExecutions).where(
      and(
        eq(flowExecutions.flowId, input.flowId),
        eq(flowExecutions.kind, input.kind),
        notInArray(
          flowExecutions.id,
          newest.map((r) => r.id),
        ),
      ),
    );
    return rows[0]?.id as string;
  });
}

/** Saved runs also fall under the temporary data rule, whichever limit comes first. */
export async function pruneExecutions(
  db: Executor,
  workspaceId: string,
  hours: number,
): Promise<number> {
  return deleteInBatches(
    db,
    'flow_executions',
    sql`${flowExecutions.workspaceId} = ${workspaceId} and ${flowExecutions.startedAt} < ${new Date(Date.now() - hours * 3_600_000)}`,
  );
}

export type Counter =
  | 'started'
  | 'succeeded'
  | 'failed'
  | 'timedOut'
  | 'reportsSent'
  | 'reportsFailed';

/** One upsert per event into the hourly rollup. */
export async function bump(
  db: Executor,
  workspaceId: string,
  flowId: string,
  counter: Counter,
): Promise<void> {
  const hour = new Date();
  hour.setMinutes(0, 0, 0);
  const column = {
    started: flowMetricsHourly.started,
    succeeded: flowMetricsHourly.succeeded,
    failed: flowMetricsHourly.failed,
    timedOut: flowMetricsHourly.timedOut,
    reportsSent: flowMetricsHourly.reportsSent,
    reportsFailed: flowMetricsHourly.reportsFailed,
  }[counter];
  await db
    .insert(flowMetricsHourly)
    .values({ workspaceId, flowId, hour, [counter]: 1 })
    .onConflictDoUpdate({
      target: [flowMetricsHourly.flowId, flowMetricsHourly.hour],
      set: { [counter]: sql`${column} + 1` },
    });
}

export async function pruneFlowMetrics(db: Executor): Promise<number> {
  return deleteInBatches(
    db,
    'flow_metrics_hourly',
    lt(flowMetricsHourly.hour, new Date(Date.now() - 400 * 86_400_000)),
  );
}

export async function registerRun(
  db: Executor,
  run: { id: string; workspaceId: string; flowId: string; instanceId: string; deadlineAt: Date },
): Promise<void> {
  const now = new Date();
  await db.insert(flowRuns).values({ ...run, startedAt: now, heartbeatAt: now });
}

export async function setRunWait(
  db: Executor,
  runId: string,
  wait: { chatId: string; nodeId: string; expiresAt: Date } | null,
): Promise<void> {
  await db
    .update(flowRuns)
    .set({
      waitChatId: wait?.chatId ?? null,
      waitNodeId: wait?.nodeId ?? null,
      waitExpiresAt: wait?.expiresAt ?? null,
      heartbeatAt: new Date(),
    })
    .where(eq(flowRuns.id, runId));
}

export async function unregisterRun(db: Executor, runId: string): Promise<void> {
  await db.delete(flowRuns).where(eq(flowRuns.id, runId));
}

export async function heartbeat(db: Executor, instanceId: string): Promise<void> {
  await db
    .update(flowRuns)
    .set({ heartbeatAt: new Date() })
    .where(eq(flowRuns.instanceId, instanceId));
}

/** Runs whose process vanished: no heartbeat for a few minutes. Returns how many were removed. */
export async function sweepDeadRuns(db: Executor): Promise<number> {
  return deleteInBatches(
    db,
    'flow_runs',
    lt(flowRuns.heartbeatAt, new Date(Date.now() - 3 * 60_000)),
  );
}
