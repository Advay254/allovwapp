import { removeChatMediaBefore } from '../messages/message-media-store.js';
import type { PurgeTarget } from '@allov/shared';
import { purgeChatData } from '../chats/chat-store.js';
import type { AppContext } from '../lib/context.js';
import { purgeMessageData } from '../messages/message-prune.js';
import { purgeStatuses } from '../statuses/status-service.js';
import { purgeViewOnce } from '../view-once/view-once-service.js';
import { pruneDeliveries } from '../webhooks/webhook-service.js';

const AFTER_NOW_MS = 60_000;

/** Removes temporary data on request. Permanent data is never touched. Returns counts. */
export async function purgeData(
  ctx: AppContext,
  workspaceId: string,
  targets: PurgeTarget[],
): Promise<Record<string, number>> {
  const db = ctx.database.db;
  const removed: Record<string, number> = {};
  for (const target of new Set(targets)) {
    if (target === 'messages') {
      await removeChatMediaBefore(ctx, workspaceId, new Date(Date.now() + 60_000));
      removed['messages'] = await purgeMessageData(db, workspaceId);
      removed['chats'] = await purgeChatData(db, workspaceId);
    } else if (target === 'statuses') {
      removed['statuses'] = await purgeStatuses(ctx, workspaceId);
    } else if (target === 'view_once') {
      removed['view_once'] = await purgeViewOnce(ctx, workspaceId);
    } else {
      removed['webhook_events'] = await pruneDeliveries(
        db,
        workspaceId,
        new Date(Date.now() + AFTER_NOW_MS),
      );
    }
  }
  return removed;
}
