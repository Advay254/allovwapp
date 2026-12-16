import { withAdvisoryLock } from '../db/db-lock.js';
import { mergeKnownDuplicates } from '../chats/chat-merge.js';
import { pruneMemory } from '../flows/flow-memory.js';
import { pruneJobs } from '../flows/flow-queue.js';
import { pruneExecutions, pruneFlowMetrics, sweepDeadRuns } from '../flows/flow-record.js';
import { pruneChatData } from '../chats/chat-store.js';
import type { AppContext } from '../lib/context.js';
import type { Job } from '../lib/job-runner.js';
import { removeChatMediaBefore } from '../messages/message-media-store.js';
import { pruneGuests } from '../members/guest-service.js';
import { moveDatabaseFiles } from '../messages/message-uploads.js';
import { pruneMessageData } from '../messages/message-prune.js';
import { pruneMetrics } from '../metrics/metrics-collector.js';
import { pruneSessionEvents } from '../sessions/session-service.js';
import { getSettings } from '../settings/settings-store.js';
import { removeExpiredStatuses } from '../statuses/status-service.js';
import { removeExpiredViewOnce } from '../view-once/view-once-service.js';
import { pruneDeliveries } from '../webhooks/webhook-service.js';
import { listAllWorkspaceIds } from '../workspaces/workspace-service.js';

/**
 * Runs hourly. Removes temporary data once it is older than the retention hours in Settings (25 hours by
 * default), and statuses with their files once they expire (48 hours by default). Permanent
 * data (accounts, sessions, keys, endpoints, audit entries, hourly counters) is not touched here.
 * Rows go in batches of 1000, so no statement runs long. An advisory lock keeps two instances from running it together.
 */
export function createRetentionJob(ctx: AppContext): Job {
  return {
    name: 'data-retention',
    everyMs: 60 * 60 * 1000,
    initialDelayMs: 2 * 60 * 1000,
    run: async () => {
      if (!ctx.database.isReady()) return;
      await withAdvisoryLock(ctx, RETENTION_LOCK_KEY, () => prune(ctx));
    },
  };
}

/** Advisory lock key of the retention job. Migrations use a different key. */
const RETENTION_LOCK_KEY = 7_302_001;

async function prune(ctx: AppContext): Promise<void> {
  {
    {
      const db = ctx.database.db;
      const settings = getSettings(ctx);
      let messages = 0;
      let events = 0;
      let webhookEvents = 0;
      let flowRows = 0;
      await moveDatabaseFiles(ctx);
      await pruneGuests(db);
      await mergeKnownDuplicates(ctx);
      for (const workspaceId of await listAllWorkspaceIds(db)) {
        const hours = (await settings.forWorkspace(workspaceId)).retention.temporaryHours;
        const cutoff = new Date(Date.now() - hours * 3_600_000);
        await removeChatMediaBefore(ctx, workspaceId, cutoff);
        messages += await pruneMessageData(db, workspaceId, cutoff);
        await pruneChatData(db, workspaceId, cutoff);
        events += await pruneSessionEvents(db, workspaceId, cutoff);
        webhookEvents += await pruneDeliveries(db, workspaceId, cutoff);
        flowRows += await pruneExecutions(db, workspaceId, hours);
      }
      const statuses = (await removeExpiredStatuses(ctx)) + (await removeExpiredViewOnce(ctx));
      await pruneMetrics(ctx);
      flowRows +=
        (await pruneMemory(db)) +
        (await pruneJobs(db)) +
        (await pruneFlowMetrics(db)) +
        (await sweepDeadRuns(db));
      if (messages + events + webhookEvents + statuses + flowRows > 0) {
        ctx.lifecycle.info(
          { messages, sessionEvents: events, webhookEvents, statuses, flowRows },
          'Retention job finished',
        );
      }
    }
  }
}
