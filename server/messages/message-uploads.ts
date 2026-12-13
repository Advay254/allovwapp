import { eq, isNotNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { messages } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { bucketFor } from '../storage/storage-s3.js';
import { extensionOf } from './message-media-store.js';

/** Uploaded files go to the bucket, never to the database. */

export const NO_STORAGE_NOTE =
  'Not stored: without a storage bucket, a failed send of this file cannot be retried.';

const PENDING_MS = 30 * 60 * 1000;
const pending = new Map<string, Buffer>();

/** A file held in memory until it is sent, used only when no bucket is set up. */
export function pendingUpload(messageId: string): Buffer | null {
  return pending.get(messageId) ?? null;
}

export function dropPendingUpload(messageId: string): void {
  pending.delete(messageId);
}

export interface UploadStore {
  /** Returns the storage key, or null when the file is held in memory. */
  save(id: string, data: Buffer, mimetype: string, fileName: string): Promise<string | null>;
  discard(id: string, key: string | null): Promise<void>;
}

export function uploadStore(ctx: AppContext, workspaceId: string, sessionId: string): UploadStore {
  return {
    async save(id, data, mimetype, fileName) {
      const bucket = await bucketFor(ctx, workspaceId);
      if (!bucket) {
        // A separate worker process cannot read the memory of this one.
        if (ctx.config.role === 'api') {
          throw new AppError('storage_not_configured', {
            message: 'File uploads need a storage bucket here. Set one up in Settings, Storage.',
          });
        }
        pending.set(id, data);
        setTimeout(() => pending.delete(id), PENDING_MS).unref();
        return null;
      }
      const key = `${workspaceId}/chat-media/${sessionId}/${id}.${extensionOf(mimetype, fileName)}`;
      await bucket.put(key, data, mimetype || 'application/octet-stream');
      return key;
    },
    async discard(id, key) {
      pending.delete(id);
      if (!key) return;
      const bucket = await bucketFor(ctx, workspaceId);
      await bucket?.remove(key).catch(() => undefined);
    },
  };
}

const digest = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

/**
 * Copies file bytes left in the database by earlier versions into the bucket, reads them back to
 * check them, and only then clears the column. Safe to run again. Without a bucket the row is left
 * as it is. Returns how many rows were moved.
 */
export async function moveDatabaseFiles(ctx: AppContext): Promise<number> {
  const db = ctx.database.db;
  let moved = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const rows = await db
      .select({
        id: messages.id,
        workspaceId: messages.workspaceId,
        sessionId: messages.sessionId,
        data: messages.mediaData,
        key: messages.mediaKey,
        mimetype: messages.mediaMimetype,
        fileName: messages.mediaFilename,
      })
      .from(messages)
      .where(sql`${isNotNull(messages.mediaData)} and ${messages.id} > ${after}`)
      .orderBy(messages.id)
      .limit(10);
    if (rows.length === 0) return moved;
    for (const row of rows) {
      after = row.id;
      if (!row.data) continue;
      try {
        let key = row.key;
        if (!key) {
          const bucket = await bucketFor(ctx, row.workspaceId);
          if (!bucket) continue;
          key = `${row.workspaceId}/chat-media/${row.sessionId}/${row.id}.${extensionOf(row.mimetype, row.fileName)}`;
          await bucket.put(key, row.data, row.mimetype ?? 'application/octet-stream');
          const copy = Buffer.from(await (await bucket.get(key)).arrayBuffer());
          if (digest(copy) !== digest(row.data)) throw new Error('The copy does not match.');
        }
        await db
          .update(messages)
          .set({ mediaKey: key, mediaData: null })
          .where(eq(messages.id, row.id));
        moved += 1;
      } catch (err) {
        ctx.logger.warn(
          { err: describeError(err), messageId: row.id },
          'Could not move a file out of the database',
        );
      }
    }
  }
}
