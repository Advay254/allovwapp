import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { onSessionStatusChange } from '../sessions/session-status-hook.js';
import { FlowEngine } from './flow-engine.js';

const engines = new WeakMap<AppContext, FlowEngine>();

/** Starts the flow engine. Called by the worker, which holds the WhatsApp sessions. */
export function startFlows(ctx: AppContext): { engine: FlowEngine; stop: () => Promise<void> } {
  const engine = new FlowEngine(ctx);
  engines.set(ctx, engine);
  engine.start();
  const unsubscribe = onSessionStatusChange((change) => {
    void engine
      .onSessionStatus(change.workspaceId, {
        sessionId: change.sessionId,
        name: change.name,
        status: change.status,
        previousStatus: change.previousStatus,
        reason: change.reason,
      })
      .catch((err: unknown) =>
        ctx.logger.warn({ err: describeError(err), scope: 'flows' }, 'Flow session trigger failed'),
      );
  });
  return {
    engine,
    stop: async () => {
      unsubscribe();
      await engine.stop();
    },
  };
}

/** The engine of this process, or undefined when this process does not run flows. */
export function flowEngineOf(ctx: AppContext): FlowEngine | undefined {
  return engines.get(ctx);
}

export function notifyMessage(
  ctx: AppContext,
  workspaceId: string,
  data: Record<string, unknown>,
): void {
  void engines
    .get(ctx)
    ?.onMessage(workspaceId, data)
    .catch((err: unknown) =>
      ctx.logger.warn({ err: describeError(err), scope: 'flows' }, 'Flow message trigger failed'),
    );
}

export function notifyStatus(
  ctx: AppContext,
  workspaceId: string,
  data: Record<string, unknown>,
): void {
  void engines
    .get(ctx)
    ?.onStatusReceived(workspaceId, data)
    .catch((err: unknown) =>
      ctx.logger.warn({ err: describeError(err), scope: 'flows' }, 'Flow status trigger failed'),
    );
}
