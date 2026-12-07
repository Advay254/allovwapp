import type { AppContext } from '../lib/context.js';
import type { RunOptions, RunOutcome } from './flow-engine-types.js';
import type { LiveFlow, LiveFlows } from './flow-live.js';
import type { WaitRegistry } from './flow-waits.js';
import type { RunServices, TriggerData } from './flow-types.js';

/** What building a run's services needs from the engine. */
export interface ServicesHost {
  ctx: AppContext;
  live: LiveFlows;
  waits: WaitRegistry;
  run: (flow: LiveFlow, trigger: TriggerData, options: RunOptions) => Promise<RunOutcome>;
}

export function buildServices(
  host: ServicesHost,
  workspaceId: string,
  settings: RunServices['settings'],
  secrets: Record<string, string>,
  aiKey: string | null,
  flowId: string,
): RunServices {
  return {
    ctx: host.ctx,
    settings,
    secrets,
    aiKey,
    waits: {
      wait: (runId, sessionId, chatId, ms, signal) =>
        host.waits.wait(runId, flowId, sessionId, chatId, ms, signal),
    },
    runFlow: async (calledId, inputs, parent) => {
      const target = await host.live.byId(workspaceId, calledId);
      if (!target || target.triggerType !== 'trigger.called') {
        return {
          status: 'failed',
          returns: null,
          message: 'The flow to call is not published or cannot be called.',
        };
      }
      const outcome = await host.run(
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
