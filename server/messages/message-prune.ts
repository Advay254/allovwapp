import { sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { deleteInBatches } from '../lib/batch-delete.js';

/** Removes stored messages and resend copies older than the cutoff. Returns the messages removed. */
export async function pruneMessageData(
  db: Executor,
  workspaceId: string,
  cutoff: Date,
): Promise<number> {
  const removed = await deleteInBatches(
    db,
    'messages',
    sql`workspace_id = ${workspaceId} and created_at < ${cutoff}`,
  );
  await deleteInBatches(
    db,
    'resend_store',
    sql`workspace_id = ${workspaceId} and created_at < ${cutoff}`,
  );
  return removed;
}

/** Removes every stored message and resend copy of a workspace. Used by the manual purge. */
export async function purgeMessageData(db: Executor, workspaceId: string): Promise<number> {
  return pruneMessageData(db, workspaceId, new Date(Date.now() + 60_000));
}
