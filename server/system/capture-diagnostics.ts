import { count, eq, max } from 'drizzle-orm';
import type { CaptureDiagnostics } from '@allov/shared';
import { sessions, statuses, viewOnceCaptures } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { bucketFor } from '../storage/storage-s3.js';

/**
 * A plain answer to "why is this page empty" for Statuses and View once. It only reads what is
 * already known: sessions, the newest item, the saving switch and the storage setup.
 */
export async function diagnoseCapture(
  ctx: AppContext,
  workspaceId: string,
  kind: 'status' | 'view_once',
): Promise<CaptureDiagnostics> {
  const db = ctx.database.db;
  const rows = await db
    .select({ status: sessions.status })
    .from(sessions)
    .where(eq(sessions.workspaceId, workspaceId));
  const connected = rows.filter((row) => row.status === 'connected').length;
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  const bucket = await bucketFor(ctx, workspaceId);
  const captureOn = kind === 'status' ? true : settings.retention.captureViewOnce;

  const table = kind === 'status' ? statuses : viewOnceCaptures;
  const newest = kind === 'status' ? statuses.postedAt : viewOnceCaptures.receivedAt;
  const [stats] = await db
    .select({ n: count(), last: max(newest) })
    .from(table)
    .where(eq(table.workspaceId, workspaceId));
  const itemCount = stats?.n ?? 0;
  const lastAt = stats?.last ? new Date(stats.last).toISOString() : null;

  const reasons: string[] = [];
  if (rows.length === 0) reasons.push('No session is linked yet. Link a number under Sessions.');
  else if (connected === 0)
    reasons.push('No session is connected right now, so nothing can arrive until one reconnects.');
  if (!captureOn)
    reasons.push('Saving view once messages is switched off. Turn it on in Settings, Data.');
  if (itemCount === 0 && connected > 0 && captureOn) {
    reasons.push(
      kind === 'status'
        ? 'No contact has posted a status since a session connected. WhatsApp only sends the statuses of people who have your number saved and share theirs with you.'
        : 'Nothing view once has arrived since a session connected. Only view once messages sent to a linked number are saved.',
    );
  }
  if (!bucket)
    reasons.push(
      kind === 'status'
        ? 'No bucket is set up, so status pictures and videos are not kept. Text statuses are listed.'
        : 'No bucket is set up, so view once files cannot be saved. Set one up under Settings, Storage.',
    );
  return {
    receiving: connected > 0 && captureOn,
    connectedSessions: connected,
    totalSessions: rows.length,
    lastAt,
    storageReady: bucket !== null,
    captureOn,
    itemCount,
    reasons,
  };
}
