import { pruneChatData } from '../chats/chat-store.js';
import type { AppContext } from '../lib/context.js';
import type { Job } from '../lib/job-runner.js';
import { pruneMessageData } from '../messages/message-prune.js';
import { pruneMetrics } from '../metrics/metrics-collector.js';
import { pruneSessionEvents } from '../sessions/session-service.js';
import { getSettings } from '../settings/settings-store.js';
import { removeExpiredStatuses } from '../statuses/status-service.js';
import { pruneDeliveries } from '../webhooks/webhook-service.js';
import { listAllWorkspaceIds } from '../workspaces/workspace-service.js';

/**
 * Runs hourly. Removes temporary data once it is older than the retention hours in Settings (25 hours by
 * default), and statuses with their files once they expire (48 hours by default). Permanent
 * data (accounts, sessions, keys, endpoints, audit entries, hourly counters) is not touched here.
 * Rows go in batches of 1000, so no statement runs long. Deleting twice is harmless, so two instances running it together need no lock.
 */
export function createRetentionJob(ctx: AppContext): Job {
  return {
    name: 'data-retention',
    everyMs: 60 * 60 * 1000,
    initialDelayMs: 2 * 60 * 1000,
    run: async () => {
      if (!ctx.database.isReady()) return;
      const db = ctx.database.db;
      const settings = getSettings(ctx);
      let messages = 0;
      let events = 0;
      let webhookEvents = 0;
      for (const workspaceId of await listAllWorkspaceIds(db)) {
        const hours = (await settings.forWorkspace(workspaceId)).retention.temporaryHours;
        const cutoff = new Date(Date.now() - hours * 3_600_000);
        messages += await pruneMessageData(db, workspaceId, cutoff);
        await pruneChatData(db, workspaceId, cutoff);
        events += await pruneSessionEvents(db, workspaceId, cutoff);
        webhookEvents += await pruneDeliveries(db, workspaceId, cutoff);
      }
      const statuses = await removeExpiredStatuses(ctx);
      await pruneMetrics(ctx);
      if (messages + events + webhookEvents + statuses > 0) {
        ctx.lifecycle.info(
          { messages, sessionEvents: events, webhookEvents, statuses },
          'Retention job finished',
        );
      }
    },
  };
}
