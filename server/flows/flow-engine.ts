import { randomUUID } from 'node:crypto';
import { cronMatches, parseCron, type Config } from '@allov/shared';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { onWake } from '../lib/wake.js';
import { getSettings } from '../settings/settings-store.js';
import { sleep } from './flow-node-core.js';
import { claimJobs, enqueueJob, finishJob, type JobRow } from './flow-queue.js';
import { bump, heartbeat, registerRun, sweepDeadRuns, unregisterRun } from './flow-record.js';
import { LiveFlows, type LiveFlow } from './flow-live.js';
import { executeFlow, type RunResult, type StepEvent } from './flow-runner.js';
import { routeMessage, routeSessionStatus, routeStatus } from './flow-engine-events.js';
import { finishRun } from './flow-finish.js';
import { Semaphore } from './flow-semaphore.js';
import { WaitRegistry } from './flow-waits.js';
import {
  RunAbort,
  type RunMode,
  type RunServices,
  type RunState,
  type RunStatus,
  type StepLog,
  type TriggerData,
} from './flow-types.js';

const MAX_PENDING_PER_CHAT = 100;

export interface RunOptions {
  mode: RunMode;
  depth?: number;
  parentSignal?: AbortSignal;
  inputs?: Record<string, unknown>;
  jobSeq?: number | null;
  /** Called flows and tests want the full result back. */
}

export interface RunOutcome {
  runId: string;
  executionId: string | null;
  steps: StepLog[];
  status: RunStatus;
  message: string | null;
  returns: unknown;
}

/**
 * Starts and supervises flow runs. It lives in the process that holds the WhatsApp sessions,
 * so events that arrive there start runs there. Calls to a flow's web address land in the API
 * process, which only records the trigger. A worker picks it up within two seconds.
 */
export class FlowEngine {
  readonly live: LiveFlows;
  readonly waits = new WaitRegistry();
  readonly instanceId = randomUUID();
  private readonly semaphore = new Semaphore();
  private readonly chains = new Map<string, { tail: Promise<void>; pending: number }>();
  private readonly controllers = new Map<AbortController, string>();
  private readonly watched = new Map<string, number>();
  private timers: NodeJS.Timeout[] = [];
  private unwake: (() => void) | null = null;
  private stopping = false;
  private polling = false;

  constructor(private readonly ctx: AppContext) {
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
    every(() => this.poll(), 2000);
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
    const until = this.watched.get(state.flowId);
    if (!until || until < Date.now()) {
      if (until) this.watched.delete(state.flowId);
      return;
    }
    publish(this.ctx, {
      workspaceId: state.workspaceId,
      type: 'flow',
      data: { flowId: state.flowId, runId: state.runId, mode: state.mode, event },
    });
  }

  // ---------------------------------------------------------------------------- events in

  async onMessage(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeMessage(this, workspaceId, data);
  }

  async onStatusReceived(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeStatus(this, workspaceId, data);
  }

  async onSessionStatus(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    await routeSessionStatus(this, workspaceId, data);
  }

  private triggerConfig(flow: LiveFlow): Config {
    return flow.compiled.trigger.config;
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
    const chain = this.chains.get(key) ?? { tail: Promise.resolve(), pending: 0 };
    if (chain.pending >= MAX_PENDING_PER_CHAT) {
      void finishJob(this.ctx.database.db, job.seq).catch(() => undefined);
      this.warn(new Error('queue full'), 'A chat has too many waiting flow runs; one was dropped');
      return;
    }
    chain.pending += 1;
    chain.tail = chain.tail
      .then(() => this.runJob(flow, job))
      .catch((err: unknown) => this.warn(err, 'A flow run failed to start'))
      .finally(() => {
        chain.pending -= 1;
        if (chain.pending === 0) this.chains.delete(key);
      });
    this.chains.set(key, chain);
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

  // ---------------------------------------------------------------------------- loops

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
    const at = new Date(minute * 60_000);
    for (const flow of await this.live.all()) {
      if (flow.triggerType !== 'trigger.schedule') continue;
      const config = this.triggerConfig(flow);
      const cron = parseCron(String(config['cron'] ?? ''));
      const zone = String(config['timezone'] || 'UTC');
      if (!cron || !cronMatches(cron, at, zone)) continue;
      const trigger: TriggerData = {
        type: 'trigger.schedule',
        label: 'Schedule',
        sessionId: flow.scope === 'session' ? flow.sessionId : null,
        chatId: null,
        messageRef: null,
        data: { scheduledFor: at.toISOString(), timezone: zone },
      };
      await this.fire(flow, trigger, `sched:${minute}`, null);
    }
  }

  // ---------------------------------------------------------------------------- one run

  private services(
    workspaceId: string,
    settings: RunServices['settings'],
    secrets: Record<string, string>,
    aiKey: string | null,
    flowId: string,
  ): RunServices {
    return {
      ctx: this.ctx,
      settings,
      secrets,
      aiKey,
      waits: {
        wait: (runId, sessionId, chatId, ms, signal) =>
          this.waits.wait(runId, flowId, sessionId, chatId, ms, signal),
      },
      runFlow: async (calledId, inputs, parent) => {
        const target = await this.live.byId(workspaceId, calledId);
        if (!target || target.triggerType !== 'trigger.called') {
          return {
            status: 'failed',
            returns: null,
            message: 'The flow to call is not published or cannot be called.',
          };
        }
        const outcome = await this.run(
          target,
          {
            type: 'trigger.called',
            label: `Called by ${parent.flowName}`,
            sessionId: parent.trigger.sessionId,
            chatId: parent.trigger.chatId,
            messageRef: parent.trigger.messageRef,
            data: { ...inputs },
          },
          { mode: parent.mode, depth: parent.depth + 1, parentSignal: parent.signal, inputs },
        );
        return { status: outcome.status, returns: outcome.returns, message: outcome.message };
      },
    };
  }

  async run(flow: LiveFlow, trigger: TriggerData, options: RunOptions): Promise<RunOutcome> {
    const settings = await getSettings(this.ctx).forWorkspace(flow.workspaceId);
    const limits = settings.flows;
    await this.semaphore.acquire(limits.maxConcurrentRuns);
    const runId = randomUUID();
    const controller = new AbortController();
    this.controllers.set(controller, flow.id);
    const minutes = Math.min(
      flow.settings.timeoutMinutes ?? limits.defaultTimeoutMinutes,
      limits.maxTimeoutMinutes,
    );
    const timer = setTimeout(
      () =>
        controller.abort(new RunAbort('timed_out', `The run took longer than ${minutes} minutes.`)),
      minutes * 60_000,
    );
    const onParent = (): void => controller.abort(options.parentSignal?.reason);
    options.parentSignal?.addEventListener('abort', onParent, { once: true });
    const live = options.mode === 'live';
    const db = this.ctx.database.db;
    const startedAt = new Date();
    let result: RunResult | null = null;
    let status: RunStatus = 'succeeded';
    let message: string | null = null;
    const secrets = await getSettings(this.ctx).flowSecrets(flow.workspaceId);
    const state: RunState = {
      runId,
      workspaceId: flow.workspaceId,
      flowId: flow.id,
      flowName: flow.name,
      mode: options.mode,
      trigger,
      depth: options.depth ?? 0,
      signal: controller.signal,
      services: this.services(
        flow.workspaceId,
        settings,
        secrets,
        await getSettings(this.ctx).aiKey(flow.workspaceId),
        flow.id,
      ),
      vars: {},
      inputs: options.inputs ?? {},
      error: trigger.type === 'trigger.error' ? trigger.data : null,
      outputs: new Map(),
      steps: 0,
      maxSteps: limits.maxSteps,
    };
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
      clearTimeout(timer);
      options.parentSignal?.removeEventListener('abort', onParent);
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
