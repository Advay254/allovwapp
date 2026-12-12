import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { bucketFor } from '../storage/storage-s3.js';
import { readStream } from './message-inbound-media.js';

const MAX_FILE_BYTES = 30 * 1024 * 1024;
/** Two downloads at a time, so a burst of photos cannot fill memory. */
const MAX_PARALLEL = 2;
let running = 0;
const waiting: Array<() => void> = [];

async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

function extensionOf(mimetype: string | null, fileName: string | null): string {
  const fromName = fileName?.includes('.') ? fileName.split('.').pop() : undefined;
  const raw = fromName ?? (mimetype ?? '').split('/')[1]?.split(';')[0] ?? 'bin';
  return raw.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
}

/**
 * Keeps a received file in the bucket while the message lives, so it still opens after WhatsApp
 * stops serving it. Skipped when no bucket is set up or the file is over 30 MB. The message row is
 * only linked to the file after it is stored. Never throws: a failure is logged and the file keeps
 * streaming live from WhatsApp.
 */
export async function saveInboundMedia(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  message: InboundMessage,
  messageId: string,
): Promise<void> {
  const media = message.media;
  if (!media || !conn || message.fromMe || message.viewOnceCapture) return;
  if (media.size !== null && media.size !== undefined && media.size > MAX_FILE_BYTES) {
    await note(ctx, messageId, 'Not saved: the file is larger than 30 MB.');
    return;
  }
  try {
    const bucket = await bucketFor(ctx, session.workspaceId);
    if (!bucket) return;
    await turn(async () => {
      const data = await readStream(await conn.downloadMedia(media), MAX_FILE_BYTES);
      const key = `${session.workspaceId}/chat-media/${messageId}.${extensionOf(media.mimetype ?? null, media.fileName ?? null)}`;
      await bucket.put(key, data, media.mimetype ?? 'application/octet-stream');
      const updated = await ctx.database.db
        .update(messages)
        .set({ mediaKey: key, mediaSize: data.length })
        .where(eq(messages.id, messageId))
        .returning({ id: messages.id });
      // The message was removed while the file was downloading, so the file is not kept.
      if (updated.length === 0) await bucket.remove(key).catch(() => undefined);
    });
  } catch (err) {
    ctx.logger.warn(
      { err: describeError(err), sessionId: session.id },
      'Could not keep a received file in storage',
    );
    await note(ctx, messageId, 'Not saved: the file could not be fetched or stored.');
  }
}

async function note(ctx: AppContext, messageId: string, text: string): Promise<void> {
  await ctx.database.db
    .update(messages)
    .set({ mediaNote: text })
    .where(eq(messages.id, messageId))
    .catch(() => undefined);
}

/** Keeps a file the account sent, the same way. A failure never affects the sent message. */
export async function saveOutboundMedia(
  ctx: AppContext,
  workspaceId: string,
  messageId: string,
  data: Buffer,
  mimetype: string,
  fileName: string | null,
): Promise<void> {
  try {
    const bucket = await bucketFor(ctx, workspaceId);
    if (!bucket) return;
    if (data.length > MAX_FILE_BYTES) {
      await note(ctx, messageId, 'Not saved: the file is larger than 30 MB.');
      return;
    }
    const key = `${workspaceId}/chat-media/${messageId}.${extensionOf(mimetype, fileName)}`;
    await bucket.put(key, data, mimetype || 'application/octet-stream');
    const updated = await ctx.database.db
      .update(messages)
      .set({ mediaKey: key, mediaSize: data.length, mediaMimetype: mimetype || null })
      .where(eq(messages.id, messageId))
      .returning({ id: messages.id });
    if (updated.length === 0) await bucket.remove(key).catch(() => undefined);
  } catch (err) {
    ctx.logger.warn(
      { err: describeError(err), messageId },
      'Could not keep a sent file in storage',
    );
    await note(ctx, messageId, 'Not saved: the file could not be stored.');
  }
}

/**
 * Removes the stored files of messages older than the cutoff, a batch at a time. Run before the
 * message rows are deleted. A file that cannot be removed keeps its row, so the next run tries again.
 */
export async function removeChatMediaBefore(
  ctx: AppContext,
  workspaceId: string,
  cutoff: Date,
  sessionId?: string,
): Promise<number> {
  const db = ctx.database.db;
  const bucket = await bucketFor(ctx, workspaceId);
  let removed = 0;
  for (;;) {
    const rows = await db
      .select({ id: messages.id, key: messages.mediaKey })
      .from(messages)
      .where(
        and(
          eq(messages.workspaceId, workspaceId),
          isNotNull(messages.mediaKey),
          lt(messages.createdAt, cutoff),
          sessionId ? eq(messages.sessionId, sessionId) : undefined,
        ),
      )
      .limit(200);
    if (rows.length === 0) return removed;
    let progress = 0;
    for (const row of rows) {
      if (row.key && bucket) {
        try {
          await bucket.remove(row.key);
        } catch (err) {
          ctx.logger.warn(
            { err: describeError(err), messageId: row.id },
            'Could not remove a stored chat file',
          );
          continue;
        }
      }
      await db
        .update(messages)
        .set({ mediaKey: null })
        .where(and(eq(messages.id, row.id), sql`${messages.mediaKey} is not null`));
      progress += 1;
      removed += 1;
    }
    // Nothing could be removed, so stop instead of asking for the same rows again.
    if (progress === 0) return removed;
  }
}

/** Removes every stored chat file of one session. Run before the session is deleted. */
export async function removeSessionChatMedia(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
): Promise<void> {
  await removeChatMediaBefore(ctx, workspaceId, new Date(Date.now() + 60_000), sessionId);
}
