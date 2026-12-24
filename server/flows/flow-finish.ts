import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import type { JobRow } from './flow-queue.js';
import { enqueueJob } from './flow-queue.js';
import { noteLastRun } from './flow-progress.js';
import { bump, saveExecution, type ExecutionKind } from './flow-record.js';
import { redactSecrets } from './flow-resolve.js';
import { scrubMediaLinks } from '../media/media-link.js';
import type { LiveFlow, LiveFlows } from './flow-live.js';
import type { RunResult } from './flow-runner.js';
import { isSuccess, type RunState, type RunStatus, type TriggerData } from './flow-types.js';

/** What the recording code needs from the engine. */
export interface FinishHost {
  live: LiveFlows;
  instanceId: string;
  dispatch: (flow: LiveFlow, job: JobRow, chatKey: string | null) => void;
  warn: (err: unknown, message: string) => void;
}

export interface FinishOptions {
  mode: string;
}

export async function finishRun(
  ctx: AppContext,
  host: FinishHost,
  flow: LiveFlow,
  state: RunState,
  options: FinishOptions,
  startedAt: Date,
  result: RunResult | null,
  status: RunStatus,
  rawMessage: string | null,
): Promise<string | null> {
  const db = ctx.database.db;
  const live = options.mode === 'live';
  const message = rawMessage
    ? scrubMediaLinks(redactSecrets(rawMessage, state.services.secrets))
    : null;
  try {
    if (live) {
      const counter = isSuccess(status)
        ? 'succeeded'
        : status === 'timed_out'
          ? 'timedOut'
          : 'failed';
      if (status !== 'cancelled') {
        await bump(db, flow.workspaceId, flow.id, counter);
        await noteLastRun(db, {
          workspaceId: flow.workspaceId,
          flowId: flow.id,
          ok: isSuccess(status),
          message,
        });
      }
    }
    const failed = !isSuccess(status);
    const kind: ExecutionKind = !live ? 'test' : failed ? 'failed' : 'success';
    // The full record of a kind is off until the flow turns it on. A live run still gets a light one.
    const wanted =
      kind === 'test'
        ? flow.settings.saveTest === true
        : kind === 'failed'
          ? flow.settings.saveFailed === true
          : flow.settings.saveSuccess === true && !result?.filtered;
    let executionId: string | null = null;
    // A live run always leaves a light record. A test run is saved only when its setting is on.
    const light = !wanted && live && !result?.filtered;
    if (wanted || light) {
      executionId = await saveExecution(db, {
        workspaceId: flow.workspaceId,
        flowId: flow.id,
        kind,
        status,
        triggerLabel: state.trigger.label,
        sessionId: state.trigger.sessionId,
        startedAt,
        steps: result?.steps ?? [],
        trigger: redactSecrets(state.trigger.data, state.services.secrets),
        message,
        returns: result?.returns ?? null,
        light,
        runId: state.runId,
        sourceRunId: sourceRunOf(state.trigger),
      });
    }
    publish(ctx, {
      workspaceId: flow.workspaceId,
      type: 'flow',
      data: { flowId: flow.id, runId: state.runId, finished: status },
    });
    // Only the top level flow reports. A failure in a called flow reaches it as a failed step.
    if (live && failed && status !== 'cancelled' && state.depth === 0)
      await reportError(ctx, host, flow, state, result, status, message, startedAt);
    return executionId;
  } catch (err) {
    host.warn(err, 'Could not record a flow run');
    return null;
  }
}

/** The id of the failed run that started an error flow run. */
function sourceRunOf(trigger: TriggerData): string | null {
  if (trigger.type !== 'trigger.error') return null;
  const run = (trigger.data as { run?: { id?: unknown } } | null)?.run;
  return typeof run?.id === 'string' ? run.id : null;
}

/** Hands a failed run to the error flow chosen in the failing flow's settings. */
async function reportError(
  ctx: AppContext,
  host: FinishHost,
  flow: LiveFlow,
  state: RunState,
  result: RunResult | null,
  status: RunStatus,
  message: string | null,
  startedAt: Date,
): Promise<void> {
  const targetId = flow.settings.errorFlowId;
  // A flow that was started by an error flow never reports again, so reports cannot loop.
  if (!targetId || flow.triggerType === 'trigger.error' || targetId === flow.id) return;
  const target = await host.live.byId(flow.workspaceId, targetId);
  const db = ctx.database.db;
  if (!target || target.triggerType !== 'trigger.error') {
    await bump(db, flow.workspaceId, flow.id, 'reportsFailed');
    return;
  }
  const node = result?.failedNode;
  const trigger: TriggerData = {
    type: 'trigger.error',
    label: `Error in ${flow.name}`,
    sessionId: state.trigger.sessionId,
    chatId: null,
    messageRef: null,
    data: {
      workflow: { id: flow.id, name: flow.name },
      run: {
        id: state.runId,
        status,
        mode: 'production',
        trigger: state.trigger.label,
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        url: `${ctx.config.baseUrl}${ctx.config.adminPath}/flows/${flow.id}`,
      },
      node: node ? { id: node.id, name: node.name, type: node.type } : null,
      error: {
        code: node?.code ?? status,
        message: message ?? '',
        cause: scrubMediaLinks(node?.cause ?? null),
        hint: node?.hint ?? null,
        attempts: node?.attempts ?? 0,
        ...(node?.statusCode ? { statusCode: node.statusCode } : {}),
        snippet: scrubMediaLinks(node?.snippet ?? null),
      },
      session: state.trigger.sessionId ? { id: state.trigger.sessionId } : null,
    },
  };
  const job = await enqueueJob(db, {
    workspaceId: flow.workspaceId,
    flowId: target.id,
    dedupeKey: `err:${state.runId}`,
    sessionId: trigger.sessionId,
    chatKey: null,
    payload: { trigger },
    claimBy: host.instanceId,
  }).catch(() => null);
  if (!job) return;
  await bump(db, flow.workspaceId, flow.id, 'reportsSent');
  host.dispatch(target, job, null);
}
