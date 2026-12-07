import { buildServices, type ServicesHost } from './flow-engine-services.js';
import type { RunOptions } from './flow-engine-types.js';
import type { LiveFlow } from './flow-live.js';
import { RunAbort, type RunServices, RunState, TriggerData } from './flow-types.js';

/** The state one run starts with: who triggered it, its limits and the services its steps use. */
export function buildRunState(
  host: ServicesHost,
  flow: LiveFlow,
  trigger: TriggerData,
  options: RunOptions,
  signal: AbortSignal,
  runId: string,
  input: {
    settings: RunServices['settings'];
    secrets: Record<string, string>;
    aiKey: string | null;
  },
): RunState {
  return {
    runId,
    workspaceId: flow.workspaceId,
    flowId: flow.id,
    flowName: flow.name,
    mode: options.mode,
    trigger,
    depth: options.depth ?? 0,
    signal,
    services: buildServices(
      host,
      flow.workspaceId,
      input.settings,
      input.secrets,
      input.aiKey,
      flow.id,
    ),
    vars: {},
    inputs: options.inputs ?? {},
    error: trigger.type === 'trigger.error' ? trigger.data : null,
    outputs: new Map(),
    steps: 0,
    maxSteps: input.settings.flows.maxSteps,
  };
}

/** An abort controller that fires on the run's time limit or when a calling flow is stopped. */
export function armRun(
  minutes: number,
  parentSignal: AbortSignal | undefined,
): { controller: AbortController; disarm: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(
    () =>
      controller.abort(new RunAbort('timed_out', `The run took longer than ${minutes} minutes.`)),
    minutes * 60_000,
  );
  const onParent = (): void => controller.abort(parentSignal?.reason);
  parentSignal?.addEventListener('abort', onParent, { once: true });
  return {
    controller,
    disarm: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParent);
    },
  };
}
