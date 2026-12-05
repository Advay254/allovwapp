import { randomUUID } from 'node:crypto';
import type { ConditionGroup } from '@allov/shared';
import { evaluateCase, evaluateGroup } from './flow-condition.js';
import { render, renderValue } from './flow-resolve.js';
import { FlowStepError, RunAbort, type NodeExecutor, type RunState } from './flow-types.js';

/** Sleeps, but ends early with the right reason when the run is cancelled or times out. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortReason(signal));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function abortReason(signal: AbortSignal): RunAbort {
  const reason = signal.reason as unknown;
  return reason instanceof RunAbort ? reason : new RunAbort('cancelled', 'The run was cancelled.');
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export const triggerNode: NodeExecutor = async (_node, _config, run) => ({
  output: run.trigger.data,
});

export const ifNode: NodeExecutor = async (_node, config, run) => {
  const result = evaluateGroup(config['root'] as ConditionGroup, run);
  return { output: { result }, handles: [result ? 'true' : 'false'] };
};

export const filterNode: NodeExecutor = async (_node, config, run) => {
  const pass = evaluateGroup(config['root'] as ConditionGroup, run);
  return pass
    ? { output: { passed: true } }
    : {
        output: { passed: false },
        stop: { outcome: 'success', message: 'Filtered out', returns: null },
      };
};

export const switchNode: NodeExecutor = async (_node, config, run) => {
  const value = render(text(config['value']), run);
  const cases =
    (config['cases'] as Array<{ id: string; label: string; operator: string; value: string }>) ??
    [];
  const hit = cases.find((c) => evaluateCase(value, c, run));
  return {
    output: { value, matched: hit?.label ?? 'Default' },
    handles: [hit ? hit.id : 'default'],
  };
};

export const mergeNode: NodeExecutor = async () => ({ output: {} });

export const stopNode: NodeExecutor = async (_node, config, run) => {
  const returns: Record<string, unknown> = {};
  for (const item of (config['returns'] as Array<{ key: string; value: string }> | undefined) ??
    []) {
    if (item.key) returns[item.key] = renderValue(item.value ?? '', run);
  }
  const failure = config['outcome'] === 'failure';
  return {
    output: { returns },
    stop: {
      outcome: failure ? 'failure' : 'success',
      message: render(text(config['message']), run),
      returns,
    },
  };
};

export const setVariableNode: NodeExecutor = async (_node, config, run) => {
  const name = text(config['name']);
  const value = renderValue(text(config['value']), run);
  if (Buffer.byteLength(JSON.stringify(value ?? null)) > 32_768) {
    throw new FlowStepError('value_too_large', 'That variable is larger than 32 KB.');
  }
  run.vars[name] = value;
  return { output: { name, value } };
};

export const waitNode: NodeExecutor = async (_node, config, run) => {
  const seconds = Math.min(Math.max(Number(config['seconds']) || 0, 1), 86_400);
  if (run.mode === 'test_dry')
    return { output: { waited: 0 }, note: `Skipped a ${seconds} second wait in the test.` };
  await sleep(seconds * 1000, run.signal);
  return { output: { waited: seconds } };
};

export const waitReplyNode: NodeExecutor = async (_node, config, run) => {
  const { sessionId, chatId } = run.trigger;
  if (!sessionId || !chatId) {
    throw new FlowStepError(
      'no_chat',
      'Wait for reply needs a flow that starts from a chat message.',
    );
  }
  const seconds = Math.min(Math.max(Number(config['timeoutSeconds']) || 1, 1), 86_400);
  if (run.mode === 'test_dry') {
    return {
      output: { replied: false },
      handles: ['noreply'],
      note: 'Test runs do not wait for a real reply.',
    };
  }
  const reply = await run.services.waits.wait(
    run.runId,
    sessionId,
    chatId,
    seconds * 1000,
    run.signal,
  );
  return reply
    ? {
        output: { replied: true, text: reply.text, messageId: reply.messageId },
        handles: ['reply'],
      }
    : { output: { replied: false }, handles: ['noreply'] };
};

export const runFlowNode: NodeExecutor = async (_node, config, run) => {
  const flowId = text(config['flowId']);
  if (run.depth + 1 > run.services.settings.flows.maxCallDepth) {
    throw new FlowStepError(
      'call_depth',
      `Flows may call each other ${run.services.settings.flows.maxCallDepth} levels deep at most.`,
    );
  }
  const inputs: Record<string, unknown> = {};
  for (const item of (config['inputs'] as Array<{ name: string; value: string }> | undefined) ??
    []) {
    if (item.name) inputs[item.name] = renderValue(item.value ?? '', run);
  }
  if (run.mode === 'test_dry')
    return { output: { called: false }, note: 'Test runs do not call other flows.' };
  if (config['wait'] === false) {
    void run.services.runFlow(flowId, inputs, run).catch(() => undefined);
    return { output: { started: true, runId: randomUUID() } };
  }
  const result = await run.services.runFlow(flowId, inputs, run);
  if (result.status !== 'succeeded') {
    throw new FlowStepError(
      'called_flow_failed',
      result.message ?? 'The flow that was called did not finish.',
    );
  }
  return { output: { returns: result.returns } };
};

export type { RunState };
