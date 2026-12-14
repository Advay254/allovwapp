import { startScheduleWorker } from './messages/scheduled.js';
import { JobRunner } from './lib/job-runner.js';
import type { AppContext } from './lib/context.js';
import { createCryptoBox } from './lib/crypto-box.js';
import { describeError } from './lib/log.js';
import { startFlows } from './flows/flow-index.js';
import { MessageEngine } from './messages/message-engine.js';
import { createProvider, installConsoleFilter } from './provider/provider-index.js';
import { setConnectionSource } from './sessions/session-connections.js';
import { SessionSupervisor } from './sessions/session-supervisor.js';
import { createRetentionJob } from './system/system-retention.js';
import { createSweepJob } from './system/system-sweep.js';
import { WebhookDeliverer } from './webhooks/webhook-delivery.js';

/**
 * Worker role: the hourly sweep and retention jobs, the session supervisor that owns every
 * WhatsApp socket, the paced message sender and the webhook deliverer.
 */
export function startWorker(ctx: AppContext): { stop: () => Promise<void> } {
  // The Signal library prints session secrets to the console. This must be in place first.
  installConsoleFilter();

  const runner = new JobRunner(ctx.logger, { concurrency: 1, tickMs: 30_000 });
  runner.register(createSweepJob(ctx));
  runner.register(createRetentionJob(ctx));
  runner.start();

  const box = createCryptoBox(ctx.config.encryptionKey);
  const engine = new MessageEngine(ctx);
  const supervisor = new SessionSupervisor(ctx, createProvider(ctx.logger), box, engine.hooks);
  engine.setConnectionSource({
    getConnection: (sessionId) => supervisor.getConnection(sessionId),
    connectedRefs: () => supervisor.connectedRefs(),
  });
  setConnectionSource((sessionId) => supervisor.getConnection(sessionId));
  const deliverer = new WebhookDeliverer(ctx, box);

  // The loops wait for the database themselves, so they can start right away.
  supervisor.start();
  engine.start();
  startScheduleWorker(ctx);
  deliverer.start();
  const flows = startFlows(ctx);

  return {
    stop: async () => {
      // Sockets first: they flush credentials and give back their leases while the database is open.
      await supervisor.stop().catch((err: unknown) => {
        ctx.logger.error(
          { err: describeError(err) },
          'Could not stop the session supervisor cleanly',
        );
      });
      await flows.stop();
      await engine.stop();
      await deliverer.stop();
      await runner.stop();
    },
  };
}
