import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { bucketFor } from '../storage/storage-s3.js';
import { largestFileBytes, tooLargeText } from '../media/media-limit.js';
import { once, spool, TooLarge, transfer } from '../media/media-spool.js';
import { AppError } from '../lib/app-error.js';

export function extensionOf(mimetype: string | null, fileName: string | null): string {
  const fromName = fileName?.includes('.') ? fileName.split('.').pop() : undefined;
  const raw = fromName ?? (mimetype ?? '').split('/')[1]?.split(';')[0] ?? 'bin';
  return raw.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
}

/**
 * Keeps a received file in the bucket while the message lives, so it still opens after WhatsApp
 * stops serving it. Skipped when no bucket is set up. The message row is only linked to the file
 * after it is stored. Never throws: a failure is logged and noted on the message.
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
  let limit = 0;
  try {
    limit = await largestFileBytes(ctx, session.workspaceId);
    if ((media.size ?? 0) > limit) throw new TooLarge();
    const bucket = await bucketFor(ctx, session.workspaceId);
    if (!bucket) return;
    await once(`chat:${messageId}`, () =>
      transfer(async () => {
        const file = await spool(await conn.downloadMedia(media), limit);
        try {
          const mimetype = media.mimetype ?? 'application/octet-stream';
          const key = `${session.workspaceId}/chat-media/${session.id}/${messageId}.${extensionOf(media.mimetype ?? null, media.fileName ?? null)}`;
          await bucket.put(key, await file.blob(mimetype), mimetype);
          const updated = await ctx.database.db
            .update(messages)
            .set({ mediaKey: key, mediaSize: file.size })
            .where(eq(messages.id, messageId))
            .returning({ id: messages.id });
          // The message was removed while the file was downloading, so the file is not kept.
          if (updated.length === 0) await bucket.remove(key).catch(() => undefined);
        } finally {
          await file.remove();
        }
      }),
    );
  } catch (err) {
    ctx.logger.warn(
      { err: describeError(err), sessionId: session.id },
      'Could not keep a received file in storage',
    );
    await note(
      ctx,
      messageId,
      err instanceof TooLarge
        ? `Not saved: ${tooLargeText(limit)}`
        : err instanceof AppError
          ? `Not saved: ${err.message}`
          : 'Not saved: the file could not be fetched or stored.',
    );
  }
}

/** Removes the stored files of messages that are being deleted. */
export async function removeStoredMedia(
  ctx: AppContext,
  workspaceId: string,
  keys: Array<string | null>,
): Promise<void> {
  const wanted = keys.filter((key): key is string => key !== null);
  if (wanted.length === 0) return;
  const bucket = await bucketFor(ctx, workspaceId);
  if (!bucket) return;
  for (const key of wanted) {
    await bucket.remove(key).catch((err: unknown) => {
      ctx.logger.warn({ err: describeError(err) }, 'Could not remove a stored chat file');
    });
  }
}

async function note(ctx: AppContext, messageId: string, text: string): Promise<void> {
  await ctx.database.db
    .update(messages)
    .set({ mediaNote: text })
    .where(eq(messages.id, messageId))
    .catch(() => undefined);
}

/** Keeps a file sent from an address or a flow. A failure never affects the sent message. */
export async function saveOutboundMedia(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
  data: Buffer,
  mimetype: string,
  fileName: string | null,
): Promise<void> {
  try {
    const bucket = await bucketFor(ctx, workspaceId);
    if (!bucket) return;
    const key = `${workspaceId}/chat-media/${sessionId}/${messageId}.${extensionOf(mimetype, fileName)}`;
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
