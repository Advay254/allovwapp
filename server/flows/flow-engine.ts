import { randomUUID } from 'node:crypto';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { onWake } from '../lib/wake.js';
import { getSettings } from '../settings/settings-store.js';
import { sleep } from './flow-node-core.js';
import { claimJobs, enqueueJob, finishJob, type JobRow } from './flow-queue.js';
import { idleMs } from '../lib/idle.js';
import { bump, heartbeat, registerRun, sweepDeadRuns, unregisterRun } from './flow-record.js';
import { LiveFlows, type LiveFlow } from './flow-live.js';
import { armRun, buildRunState } from './flow-engine-state.js';
import { dueSchedules } from './flow-engine-schedule.js';
import type { RunOptions, RunOutcome } from './flow-engine-types.js';
import { executeFlow, type RunResult, type StepEvent } from './flow-runner.js';
import { routeMessage, routeSessionStatus, routeStatus } from './flow-engine-events.js';
import { finishRun } from './flow-finish.js';
import { withMediaUrl } from '../media/media-link.js';
import { ProgressRecorder } from './flow-progress.js';
import { ChainQueue } from './flow-chains.js';
import { Semaphore } from './flow-semaphore.js';
import { WaitRegistry } from './flow-waits.js';
import { RunAbort, type RunState, type RunStatus, type TriggerData } from './flow-types.js';

const MAX_PENDING_PER_CHAT = 100;

/**
 * Starts and supervises flow runs. It lives in the process that holds the WhatsApp sessions,
 * so events that arrive there start runs there. Calls to a flow's web address land in the API
 * process, which only records the trigger. A worker picks it up within two seconds.
 */
export class FlowEngine {
  readonly live: LiveFlows;
  readonly waits = new WaitRegistry();
  readonly instanceId = randomUUID();
  readonly progress = new ProgressRecorder(
    () => this.ctx.database.db,
    (err, message) => this.warn(err, message),
  );
  private readonly semaphore = new Semaphore();
  private readonly chains = new ChainQueue(MAX_PENDING_PER_CHAT);
  private readonly controllers = new Map<AbortController, string>();
  private readonly watched = new Map<string, number>();
  private timers: NodeJS.Timeout[] = [];
  private unwake: (() => void) | null = null;
  private stopping = false;
  private polling = false;

  constructor(readonly ctx: AppContext) {
    this.live = new LiveFlows(() => ctx.database.db);
  }

  get activeRuns(): number {
    return this.semaphore.count;
  }

  start(): void {
    this.unwake = onWake('flows', () => void this.poll());
    const every = (fn: () => Promise<void>, ms: number): void => {
      const t = setInterval(
        () => void fn().catch((err: unknown) => this.warn(err, 'Flow loop failed')),
        ms,
      );
      t.unref();
      this.timers.push(t);
    };
    every(() => this.poll(), idleMs(this.ctx.config.role, 2000, 30_000));
    every(() => this.tickSchedule(), 30_000);
    every(async () => {
      if (!this.ctx.database.isReady()) return;
      await heartbeat(this.ctx.database.db, this.instanceId);
      await sweepDeadRuns(this.ctx.database.db);
    }, 60_000);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.unwake?.();
    for (const t of this.timers) clearInterval(t);
    for (const c of this.controllers.keys())
      c.abort(new RunAbort('cancelled', 'The service was stopped.'));
    for (let i = 0; i < 40 && this.semaphore.count > 0; i += 1)
      await sleep(100, new AbortController().signal);
  }

  warn(err: unknown, message: string): void {
    this.ctx.logger.warn({ err: describeError(err), scope: 'flows' }, message);
  }

  /** Cancels every run of one flow. Used when a live flow is archived. */
  cancelFlow(flowId: string, reason: string): number {
    let count = 0;
    for (const [controller, id] of this.controllers) {
      if (id !== flowId) continue;
      controller.abort(new RunAbort('cancelled', reason));
      count += 1;
    }
    return count;
  }

  /** An open editor says it is watching a flow. Step notices are sent only for watched flows. */
  watch(flowId: string): void {
    this.watched.set(flowId, Date.now() + 45_000);
  }

  private emitStep(state: RunState, event: StepEvent): void {
    this.progress.record(state, event);
    const until = this.watched.get(state.flowId);
    const local = until !== undefined && until >= Date.now();
    if (!local && !this.progress.isWatched(state.flowId)) return;
    publish(this.ctx, {
      workspaceId: state.workspaceId,
      type: 'flow',
      data: { flowId: state.flowId, runId: state.runId, mode: state.mode, event },
    });
  }

  async onMessage(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeMessage(this, workspaceId, data);
  }

  async onStatusReceived(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeStatus(this, workspaceId, data);
  }

  async onSessionStatus(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeSessionStatus(this, workspaceId, data);
  }

  /** Records the trigger once, then runs it here. A second delivery of the same event does nothing. */
  async fire(
    flow: LiveFlow,
    trigger: TriggerData,
    dedupeKey: string,
    chatKey: string | null,
  ): Promise<void> {
    if (this.stopping || !this.ctx.database.isReady()) return;
    const sessionId = trigger.sessionId ?? (flow.scope === 'session' ? flow.sessionId : null);
    const job = await enqueueJob(this.ctx.database.db, {
      workspaceId: flow.workspaceId,
      flowId: flow.id,
      dedupeKey,
      sessionId,
      chatKey,
      payload: { trigger: { ...trigger, sessionId } },
      claimBy: this.instanceId,
    }).catch((err: unknown) => {
      this.warn(err, 'Could not record a flow trigger');
      return null;
    });
    if (job) this.dispatch(flow, job, chatKey);
  }

  /** One run at a time for each chat of a flow. Later messages wait in order. */
  dispatch(flow: LiveFlow, job: JobRow, chatKey: string | null): void {
    const key = `${flow.id}|${chatKey ?? job.seq}`;
    const added = this.chains.add(
      key,
      () => this.runJob(flow, job),
      (err) => this.warn(err, 'A flow run failed to start'),
    );
    if (!added) {
      void finishJob(this.ctx.database.db, job.seq).catch(() => undefined);
      this.warn(new Error('queue full'), 'A chat has too many waiting flow runs; one was dropped');
    }
  }

  private async runJob(flow: LiveFlow, job: JobRow): Promise<void> {
    try {
      await this.run(flow, job.payload.trigger, {
        mode: 'live',
        inputs: job.payload.inputs,
        jobSeq: job.seq,
      });
    } finally {
      await finishJob(this.ctx.database.db, job.seq).catch(() => undefined);
    }
  }

  /** Picks up triggers recorded by the API, for example a call to a flow's web address. */
  private async poll(): Promise<void> {
    if (this.polling || this.stopping || !this.ctx.database.isReady()) return;
    this.polling = true;
    try {
      const jobs = await claimJobs(this.ctx.database.db, this.instanceId, 20);
      for (const job of jobs) {
        const flow = await this.live.byId(job.workspaceId, job.flowId);
        if (!flow) {
          await finishJob(this.ctx.database.db, job.seq);
          continue;
        }
        this.dispatch(flow, job, null);
      }
    } finally {
      this.polling = false;
    }
  }

  private lastMinute = 0;
  private async tickSchedule(): Promise<void> {
    if (this.stopping || !this.ctx.database.isReady()) return;
    const minute = Math.floor(Date.now() / 60_000);
    if (minute === this.lastMinute) return;
    this.lastMinute = minute;
    for (const due of await dueSchedules(this.live, minute)) {
      await this.fire(due.flow, due.trigger, `sched:${minute}`, null);
    }
  }

  async run(flow: LiveFlow, trigger: TriggerData, options: RunOptions): Promise<RunOutcome> {
    const settings = await getSettings(this.ctx).forWorkspace(flow.workspaceId);
    const limits = settings.flows;
    await this.semaphore.acquire(limits.maxConcurrentRuns);
    const runId = randomUUID();
    const minutes = Math.min(
      flow.settings.timeoutMinutes ?? limits.defaultTimeoutMinutes,
      limits.maxTimeoutMinutes,
    );
    const { controller, disarm } = armRun(minutes, options.parentSignal);
    this.controllers.set(controller, flow.id);
    const live = options.mode === 'live';
    const db = this.ctx.database.db;
    const startedAt = new Date();
    let result: RunResult | null = null;
    let status: RunStatus = 'succeeded';
    let message: string | null = null;
    const secrets = await getSettings(this.ctx).flowSecrets(flow.workspaceId);
    const state = buildRunState(
      this,
      flow,
      withMediaUrl(this.ctx.config, trigger),
      options,
      controller.signal,
      runId,
      {
        settings,
        secrets,
        aiKey: await getSettings(this.ctx).aiKey(flow.workspaceId),
      },
    );
    try {
      if (live) {
        await registerRun(db, {
          id: runId,
          workspaceId: flow.workspaceId,
          flowId: flow.id,
          instanceId: this.instanceId,
          deadlineAt: new Date(Date.now() + minutes * 60_000),
        });
        await bump(db, flow.workspaceId, flow.id, 'started');
      }
      this.emitStep(state, { nodeId: flow.compiled.trigger.id, state: 'started' });
      result = await executeFlow(flow.compiled, state, {
        warn: (o, m) => this.ctx.logger.warn(o, m),
        event: (e) => this.emitStep(state, e),
      });
      status = result.status;
      message = result.message;
    } catch (err) {
      if (err instanceof RunAbort) {
        status = err.status;
        message = err.message;
      } else {
        status = 'failed';
        message = 'The run stopped because of an internal error.';
        this.warn(err, 'A flow run crashed');
      }
    } finally {
      disarm();
      this.controllers.delete(controller);
      this.semaphore.release(limits.maxConcurrentRuns);
      if (live) await unregisterRun(db, runId).catch(() => undefined);
    }
    const executionId = await finishRun(
      this.ctx,
      this,
      flow,
      state,
      options,
      startedAt,
      result,
      status,
      message,
    );
    this.emitStep(state, {
      nodeId: '',
      state: status === 'timed_out' || status === 'failed' ? 'failed' : 'succeeded',
      message: message ?? undefined,
    });
    return {
      runId,
      executionId,
      steps: result?.steps ?? [],
      status,
      message,
      returns: result?.returns ?? null,
    };
  }
}
