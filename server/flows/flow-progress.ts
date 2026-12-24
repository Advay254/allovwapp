import { and, desc, eq, gt, lt } from 'drizzle-orm';
import type { FlowProgress } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowLastRuns, flowProgress, flowWatchers } from '../db/schema-members.js';
import { scrubMediaLinks } from '../media/media-link.js';
import type { StepEvent } from './flow-runner.js';

const WATCH_MS = 45_000;
const CACHE_MS = 1500;

type Step = { nodeId: string; state: string; message: string | null; untilMs: number | null };

/** An open editor calls this. Any process reads it, so a worker in another process sees it too. */
export async function touchWatch(db: Executor, flowId: string): Promise<void> {
  const until = new Date(Date.now() + WATCH_MS);
  await db
    .insert(flowWatchers)
    .values({ flowId, until })
    .onConflictDoUpdate({ target: flowWatchers.flowId, set: { until } });
}

/**
 * Keeps the step states of each run in memory and, only while an editor watches the flow,
 * writes them to the database so the editor can read them whichever process runs the flow.
 */
export class ProgressRecorder {
  private readonly watch = new Map<string, { until: number; at: number }>();
  private readonly runs = new Map<string, Map<string, Step>>();

  constructor(
    private readonly db: () => Executor,
    private readonly warn: (err: unknown, message: string) => void,
  ) {}

  private refresh(flowId: string): void {
    const now = Date.now();
    this.watch.set(flowId, { until: this.watch.get(flowId)?.until ?? 0, at: now });
    void this.db()
      .select({ until: flowWatchers.until })
      .from(flowWatchers)
      .where(eq(flowWatchers.flowId, flowId))
      .limit(1)
      .then((rows) =>
        this.watch.set(flowId, { until: rows[0]?.until.getTime() ?? 0, at: Date.now() }),
      )
      .catch((err: unknown) => this.warn(err, 'Could not read the editor watch'));
  }

  isWatched(flowId: string): boolean {
    const hit = this.watch.get(flowId);
    if (!hit || Date.now() - hit.at > CACHE_MS) this.refresh(flowId);
    return (hit?.until ?? 0) > Date.now();
  }

  record(
    run: { runId: string; workspaceId: string; flowId: string; mode: string },
    event: StepEvent,
  ): void {
    const steps = this.runs.get(run.runId) ?? new Map<string, Step>();
    this.runs.set(run.runId, steps);
    const final = event.nodeId === '';
    if (!final) {
      steps.set(event.nodeId, {
        nodeId: event.nodeId,
        state: event.state,
        message: scrubMediaLinks(event.message ?? null),
        untilMs: event.untilMs ?? null,
      });
    }
    if (!this.isWatched(run.flowId)) {
      if (final) this.runs.delete(run.runId);
      return;
    }
    const state = final ? (event.state === 'failed' ? 'failed' : 'succeeded') : 'running';
    const values = {
      runId: run.runId,
      workspaceId: run.workspaceId,
      flowId: run.flowId,
      mode: run.mode,
      state,
      reason: final ? scrubMediaLinks(event.message ?? null) : null,
      steps: [...steps.values()],
      updatedAt: new Date(),
    };
    void this.db()
      .insert(flowProgress)
      .values(values)
      .onConflictDoUpdate({ target: flowProgress.runId, set: values })
      .catch((err: unknown) => this.warn(err, 'Could not save run progress'));
    if (final) this.runs.delete(run.runId);
  }
}

/** The newest watched run of a flow from the last two minutes, for the editor to poll. */
export async function readProgress(
  db: Executor,
  workspaceId: string,
  flowId: string,
): Promise<FlowProgress> {
  const rows = await db
    .select()
    .from(flowProgress)
    .where(
      and(
        eq(flowProgress.workspaceId, workspaceId),
        eq(flowProgress.flowId, flowId),
        gt(flowProgress.updatedAt, new Date(Date.now() - 120_000)),
      ),
    )
    .orderBy(desc(flowProgress.updatedAt))
    .limit(1);
  const row = rows[0];
  if (!row) return { runId: null, state: 'idle', reason: null, steps: [] };
  return {
    runId: row.runId,
    state: row.state === 'failed' ? 'failed' : row.state === 'succeeded' ? 'succeeded' : 'running',
    reason: row.reason,
    steps: row.steps.map((s) => ({
      nodeId: String(s['nodeId'] ?? ''),
      state: String(s['state'] ?? ''),
      message: typeof s['message'] === 'string' ? s['message'] : null,
      untilMs: typeof s['untilMs'] === 'number' ? s['untilMs'] : null,
    })),
  };
}

/** The newest live run of a flow, kept for the Flows list and the Overview. */
export async function noteLastRun(
  db: Executor,
  run: { workspaceId: string; flowId: string; ok: boolean; message: string | null },
): Promise<void> {
  const now = new Date();
  const message = run.message ? run.message.slice(0, 300) : null;
  const failed = run.ok ? {} : { failedAt: now, failedMessage: message };
  await db
    .insert(flowLastRuns)
    .values({
      flowId: run.flowId,
      workspaceId: run.workspaceId,
      lastAt: now,
      lastStatus: run.ok ? 'succeeded' : 'failed',
      lastMessage: message,
      ...failed,
    })
    .onConflictDoUpdate({
      target: flowLastRuns.flowId,
      set: {
        lastAt: now,
        lastStatus: run.ok ? 'succeeded' : 'failed',
        lastMessage: message,
        ...failed,
      },
    });
}

export async function pruneProgress(db: Executor): Promise<void> {
  await db.delete(flowProgress).where(lt(flowProgress.updatedAt, new Date(Date.now() - 600_000)));
  await db.delete(flowWatchers).where(lt(flowWatchers.until, new Date(Date.now() - 600_000)));
}
