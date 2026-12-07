import { nameKey, type FlowNode } from '@allov/shared';
import { describeError } from '../lib/log.js';
import { abortReason, sleep } from './flow-node-core.js';
import { redactSecrets } from './flow-resolve.js';
import type { Compiled } from './flow-runner-compile.js';
import { clip, EXECUTORS } from './flow-runner-nodes.js';
import type { RunHooks, RunResult } from './flow-runner-types.js';
import {
  FlowStepError,
  RunAbort,
  type NodeExecutor,
  type RunState,
  type StepLog,
} from './flow-types.js';

export { compile, type Compiled } from './flow-runner-compile.js';
export { clip } from './flow-runner-nodes.js';
export type { RunHooks, RunResult, StepEvent } from './flow-runner-types.js';

/** Walks the flow once. Steps run one after another in a fixed order; a step runs when a path leads to it. */
export async function executeFlow(
  compiled: Compiled,
  run: RunState,
  log: RunHooks,
): Promise<RunResult> {
  const edgeState = new Map<string, 'fired' | 'dead'>();
  const steps: StepLog[] = [];
  const result: RunResult = {
    status: 'succeeded',
    message: null,
    steps,
    returns: null,
    filtered: false,
    failedNode: null,
  };
  let stopped = false;
  const secrets = run.services.secrets;
  const killOutgoing = (id: string): void => {
    for (const e of compiled.outgoing.get(id) ?? []) edgeState.set(e.id, 'dead');
  };

  for (const id of compiled.order) {
    const node = compiled.nodes.get(id) as FlowNode;
    const base = {
      id: node.id,
      name: node.name,
      type: node.type,
      output: null,
      error: null,
      followed: [],
      note: null,
    };
    const incoming = compiled.incoming.get(id) ?? [];
    const reached =
      node.id === compiled.trigger.id || incoming.some((e) => edgeState.get(e.id) === 'fired');
    if (stopped || !reached) {
      killOutgoing(id);
      steps.push({ ...base, status: 'skipped', attempts: 0, startedAt: null, durationMs: 0 });
      log.event({ nodeId: id, state: 'skipped' });
      continue;
    }
    if (run.signal.aborted) throw abortReason(run.signal);
    run.steps += 1;
    if (run.steps > run.maxSteps) {
      throw new RunAbort('failed', `The run was stopped after ${run.maxSteps} steps.`);
    }

    const startedAt = new Date();
    const maxAttempts = 1 + Math.min(Math.max(node.retries ?? 0, 0), 5);
    const wait = Math.min(Math.max(node.retryWaitSeconds ?? 2, 1), 5);
    let attempts = 0;
    const waitSeconds = Number(node.config['seconds'] ?? node.config['timeoutSeconds'] ?? 0);
    log.event(
      node.type === 'action.wait' || node.type === 'action.wait_reply'
        ? { nodeId: id, state: 'waiting', untilMs: Date.now() + waitSeconds * 1000 }
        : { nodeId: id, state: 'started' },
    );
    let failure: FlowStepError | null = null;
    let outcome: Awaited<ReturnType<NodeExecutor>> | null = null;
    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        outcome = await EXECUTORS[node.type](node, node.config, run);
        failure = null;
        break;
      } catch (err) {
        if (err instanceof RunAbort) throw err;
        if (run.signal.aborted) throw abortReason(run.signal);
        failure =
          err instanceof FlowStepError
            ? err
            : (log.warn(
                { err: describeError(err), node: node.type },
                'A flow step threw an unexpected error',
              ),
              new FlowStepError('internal', 'Something went wrong inside this step.'));
        if (!failure.retryable || attempts >= maxAttempts) break;
        log.event({
          nodeId: id,
          state: 'retrying',
          attempt: attempts + 1,
          of: maxAttempts,
          nextInMs: wait * 1000,
          message: failure.message,
        });
        await sleep(wait * 1000, run.signal);
      }
    }
    const durationMs = Date.now() - startedAt.getTime();
    const started = startedAt.toISOString();

    if (failure || !outcome) {
      const err = failure as FlowStepError;
      const info = {
        code: err.code,
        message: redactSecrets(err.message, secrets),
        hint: err.hint,
        cause: err.extra.cause ?? null,
        ...(err.extra.statusCode ? { statusCode: err.extra.statusCode } : {}),
        ...(err.extra.snippet ? { snippet: redactSecrets(err.extra.snippet, secrets) } : {}),
      };
      if (node.errorBranch) {
        run.error = { node: node.id, nodeName: node.name, nodeType: node.type, ...info, attempts };
        run.outputs.set(nameKey(node.name), {
          id: node.id,
          name: node.name,
          output: { error: run.error },
        });
        for (const e of compiled.outgoing.get(id) ?? []) {
          edgeState.set(e.id, e.sourceHandle === 'error' ? 'fired' : 'dead');
        }
        steps.push({
          ...base,
          status: 'continued',
          attempts,
          startedAt: started,
          durationMs,
          error: info,
          followed: ['error'],
        });
        log.event({ nodeId: id, state: 'failed', message: info.message });
        continue;
      }
      killOutgoing(id);
      steps.push({
        ...base,
        status: 'failed',
        attempts,
        startedAt: started,
        durationMs,
        error: info,
      });
      log.event({ nodeId: id, state: 'failed', message: info.message });
      result.status = 'failed';
      result.message = `${node.name}: ${info.message}`;
      result.failedNode = {
        id: node.id,
        name: node.name,
        type: node.type,
        code: err.code,
        message: info.message,
        attempts,
        hint: err.hint,
        cause: info.cause,
        statusCode: err.extra.statusCode ?? null,
        snippet: info.snippet ?? null,
      };
      stopped = true;
      continue;
    }

    run.outputs.set(nameKey(node.name), {
      id: node.id,
      name: node.name,
      output: outcome.output ?? null,
    });
    const handles = outcome.handles ?? ['out'];
    for (const e of compiled.outgoing.get(id) ?? []) {
      edgeState.set(e.id, handles.includes(e.sourceHandle) ? 'fired' : 'dead');
    }
    const stoppedHere = outcome.stop;
    const stoppedFailure = stoppedHere?.outcome === 'failure';
    steps.push({
      ...base,
      status: stoppedFailure ? 'failed' : 'succeeded',
      error: stoppedFailure
        ? { code: 'stopped', message: stoppedHere?.message ?? '', hint: null }
        : null,
      attempts,
      startedAt: started,
      durationMs,
      output: redactSecrets(clip(outcome.output), secrets),
      followed: stoppedHere ? [] : handles,
      note: outcome.note ?? (stoppedHere ? stoppedHere.message || null : null),
    });
    log.event({
      nodeId: id,
      state: stoppedFailure ? 'failed' : 'succeeded',
      ...(stoppedFailure ? { message: stoppedHere?.message ?? '' } : {}),
    });
    if (stoppedHere) {
      stopped = true;
      result.returns = stoppedHere.returns;
      if (node.type === 'logic.filter') result.filtered = true;
      if (stoppedHere.outcome === 'failure') {
        result.status = 'failed';
        result.message =
          stoppedHere.message || `${node.name}: the flow was stopped with a failure.`;
      }
    }
  }
  if (result.status === 'succeeded' && steps.some((s) => s.status === 'continued')) {
    result.status = 'succeeded_with_warnings';
  }
  return result;
}
