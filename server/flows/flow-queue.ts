import { eq, lt, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { flowJobs } from '../db/schema.js';
import { deleteInBatches } from '../lib/batch-delete.js';
import type { TriggerData } from './flow-types.js';

export interface JobPayload {
  trigger: TriggerData;
  inputs?: Record<string, unknown>;
}

export interface JobRow {
  seq: number;
  workspaceId: string;
  flowId: string;
  payload: JobPayload;
}

/**
 * Records that an event wants to start a flow. The unique key means an event that is delivered
 * twice, or seen by two instances, starts one run. With `claimBy` the caller runs the job itself.
 * Returns the job when this call created it, or null when the event was already recorded.
 */
export async function enqueueJob(
  db: Executor,
  job: {
    workspaceId: string;
    flowId: string;
    dedupeKey: string;
    sessionId: string | null;
    chatKey: string | null;
    payload: JobPayload;
    claimBy: string | null;
  },
): Promise<JobRow | null> {
  const rows = await db
    .insert(flowJobs)
    .values({
      workspaceId: job.workspaceId,
      flowId: job.flowId,
      dedupeKey: job.dedupeKey.slice(0, 200),
      sessionId: job.sessionId,
      chatKey: job.chatKey,
      payload: job.payload as unknown as Record<string, unknown>,
      claimedAt: job.claimBy ? new Date() : null,
      claimedBy: job.claimBy,
    })
    .onConflictDoNothing()
    .returning({ seq: flowJobs.seq });
  const seq = rows[0]?.seq;
  if (seq === undefined) return null;
  return { seq, workspaceId: job.workspaceId, flowId: job.flowId, payload: job.payload };
}

/** Takes waiting jobs, oldest first. Several instances can call this at once without clashing. */
export async function claimJobs(
  db: Executor,
  instanceId: string,
  limit: number,
): Promise<JobRow[]> {
  const result = await db.execute(sql`
    update allov.flow_jobs set claimed_at = now(), claimed_by = ${instanceId}
    where seq in (
      select seq from allov.flow_jobs where claimed_at is null order by seq limit ${limit} for update skip locked
    )
    returning seq, workspace_id, flow_id, payload`);
  return (
    result.rows as Array<{
      seq: number;
      workspace_id: string;
      flow_id: string;
      payload: JobPayload;
    }>
  ).map((r) => ({
    seq: r.seq,
    workspaceId: r.workspace_id,
    flowId: r.flow_id,
    payload: r.payload,
  }));
}

export async function finishJob(db: Executor, seq: number): Promise<void> {
  await db.delete(flowJobs).where(eq(flowJobs.seq, seq));
}

/** Unclaimed jobs older than ten minutes are stale triggers. Claimed ones left behind by a crash go after two hours. */
export async function pruneJobs(db: Executor): Promise<number> {
  const stale = await deleteInBatches(
    db,
    'flow_jobs',
    sql`${flowJobs.claimedAt} is null and ${flowJobs.createdAt} < ${new Date(Date.now() - 10 * 60_000)}`,
  );
  const orphaned = await deleteInBatches(
    db,
    'flow_jobs',
    lt(flowJobs.claimedAt, new Date(Date.now() - 2 * 3_600_000)),
  );
  return stale + orphaned;
}
