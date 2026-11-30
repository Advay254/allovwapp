import type { Job } from '../lib/job-runner.js';
import type { AppContext } from '../lib/context.js';
import { pruneMessages } from '../messages/message-service.js';
import { pruneSessionEvents } from '../sessions/session-service.js';

/**
 * Deletes session history and stored messages past their retention periods
 * (SESSION_EVENT_RETENTION_DAYS and MESSAGE_RETENTION_DAYS). Webhook events carry message text,
 * so they follow the message period. Runs every hour. Deleting twice is harmless, so two
 * instances running it at the same moment need no lock.
 */
export function createRetentionJob(ctx: AppContext): Job {
  return {
    name: 'data-retention',
    everyMs: 60 * 60 * 1000,
    initialDelayMs: 2 * 60 * 1000,
    run: async () => {
      if (!ctx.database.isReady()) return;
      const db = ctx.database.db;
      const events = await pruneSessionEvents(db, ctx.config.sessionEventRetentionDays);
      const removed = await pruneMessages(db, ctx.config.messageRetentionDays);
      if (events > 0 || removed.messages > 0 || removed.deliveries > 0) {
        ctx.lifecycle.info(
          { sessionEvents: events, messages: removed.messages, webhookEvents: removed.deliveries },
          'Retention job finished',
        );
      }
    },
  };
}
