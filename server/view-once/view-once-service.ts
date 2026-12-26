import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { ViewOnceItem, ViewOnceList } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { viewOnceCaptures } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { largestFileBytes, tooLargeText } from '../media/media-limit.js';
import { once, spool, TooLarge, transfer, type Spooled } from '../media/media-spool.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import { getSettings } from '../settings/settings-store.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { bucketFor, type Bucket } from '../storage/storage-s3.js';
import { publish } from '../events/event-bus.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';

type Row = typeof viewOnceCaptures.$inferSelect;

export function toViewOnceItem(row: Row): ViewOnceItem {
  return {
    id: row.id,
    sessionId: row.sessionId,
    chatId: row.chatId,
    providerMessageId: row.providerMessageId,
    senderJid: row.senderJid,
    senderName: row.senderName,
    kind: row.kind,
    caption: row.caption,
    mimetype: row.mimetype,
    size: row.size,
    hasFile: row.storageKey !== null,
    failure: row.failure,
    receivedAt: row.receivedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

function extensionOf(mimetype: string | null): string {
  const raw = (mimetype ?? '').split('/')[1]?.split(';')[0] ?? 'bin';
  return raw.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
}

/**
 * Saves the file of a view once message in the bucket, the same way status files are saved, and
 * keeps it until it expires. The message row itself stays metadata only. Nothing is kept when
 * saving is switched off or no bucket is set up. Never throws: a failure is logged.
 */
export async function captureViewOnce(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  message: InboundMessage,
): Promise<void> {
  await once(`view-once:${session.id}:${message.providerMessageId}`, () =>
    capture(ctx, session, conn, message),
  );
}

/** Saves the view once file a reply quoted, under the id of the original message. */
export async function captureQuotedViewOnce(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  message: InboundMessage,
): Promise<void> {
  const quote = message.quotedViewOnce;
  if (!quote) return;
  await captureViewOnce(ctx, session, conn, {
    ...message,
    providerMessageId: quote.providerMessageId,
    sender: quote.sender ?? message.chatId,
    senderName: null,
    fromMe: false,
    viewOnceCapture: { kind: quote.kind, caption: quote.caption, media: quote.media },
  });
}

/** Only an answer of "gone" from WhatsApp's file server means the file no longer exists. */
function isGone(err: unknown): boolean {
  const held = err as {
    output?: { statusCode?: number };
    status?: number;
    statusCode?: number;
    data?: { status?: number };
  };
  const status = held.output?.statusCode ?? held.statusCode ?? held.status ?? held.data?.status;
  return status === 404 || status === 410;
}

async function capture(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  message: InboundMessage,
): Promise<void> {
  const held = message.viewOnceCapture;
  if (!held) return;
  const db = ctx.database.db;
  const trace = (stage: string): void => {
    ctx.logger.info(
      { sessionId: session.id, messageId: message.providerMessageId },
      `view once: ${stage}`,
    );
  };
  trace('detected');
  let key: string | null = null;
  let bucket: Bucket | null = null;
  try {
    const settings = await getSettings(ctx).forWorkspace(session.workspaceId);
    const known = await db
      .select({ id: viewOnceCaptures.id, storageKey: viewOnceCaptures.storageKey })
      .from(viewOnceCaptures)
      .where(
        and(
          eq(viewOnceCaptures.sessionId, session.id),
          eq(viewOnceCaptures.providerMessageId, message.providerMessageId),
        ),
      )
      .limit(1);
    // The same message delivered twice is saved once.
    const [earlier] = known;
    if (earlier?.storageKey) return;
    // A failed try has no file. A later delivery or reply replaces it.
    if (earlier) await db.delete(viewOnceCaptures).where(eq(viewOnceCaptures.id, earlier.id));
    // A message that cannot be saved still leaves a row, so the chat can say why.
    const noteFailure = async (reason: string): Promise<void> => {
      trace(reason.replace(/^Not saved/, 'not saved'));
      const now = new Date();
      const rows = await db
        .insert(viewOnceCaptures)
        .values({
          workspaceId: session.workspaceId,
          sessionId: session.id,
          providerMessageId: message.providerMessageId,
          chatId: message.chatId,
          senderJid: message.sender ?? message.chatId,
          senderName: message.senderName,
          kind: held.kind,
          caption: held.caption,
          mimetype: held.media.mimetype ?? null,
          storageKey: null,
          failure: reason,
          size: null,
          receivedAt: now,
          expiresAt: new Date(now.getTime() + settings.retention.viewOnceHours * 3_600_000),
        })
        .onConflictDoNothing()
        .returning({ id: viewOnceCaptures.id });
      if (rows[0])
        publish(ctx, {
          workspaceId: session.workspaceId,
          type: 'view_once',
          data: { sessionId: session.id, captureId: rows[0].id },
        });
    };
    if (!settings.retention.captureViewOnce) {
      await noteFailure('Not saved: saving view once messages is switched off.');
      return;
    }
    bucket = await bucketFor(ctx, session.workspaceId);
    if (!bucket) {
      await noteFailure('Not saved: no storage bucket is set up.');
      return;
    }
    if (!conn) {
      await noteFailure('Not saved: the session was not connected when it arrived.');
      return;
    }
    const id = randomUUID();
    const mimetype = held.media.mimetype ?? 'application/octet-stream';
    const limit = await largestFileBytes(ctx, session.workspaceId);
    let file: Spooled;
    try {
      file = await transfer(async () => spool(await conn.downloadMedia(held.media), limit));
    } catch (err) {
      ctx.logger.warn(
        {
          err: describeError(err),
          sessionId: session.id,
          messageId: message.providerMessageId,
        },
        'Could not download a view once file',
      );
      await noteFailure(
        err instanceof TooLarge
          ? `Not saved: ${tooLargeText(limit)}`
          : /empty media key/i.test(describeError(err).message)
            ? 'Not saved: WhatsApp no longer sends view once files to linked devices. Open it on your phone.'
            : !isGone(err)
              ? `Not saved: the file could not be read (${describeError(err).message.slice(0, 120)}).`
              : message.fromMe
                ? 'Not saved: it was sent from your own phone, and WhatsApp does not share that file.'
                : 'Not saved: WhatsApp no longer had the file.',
      );
      return;
    }
    const size = file.size;
    key = `${session.workspaceId}/view-once/${id}.${extensionOf(mimetype)}`;
    try {
      await bucket.put(key, await file.blob(mimetype), mimetype);
    } catch (err) {
      ctx.logger.warn(
        { err: describeError(err), sessionId: session.id, messageId: message.providerMessageId },
        'Could not store a view once file',
      );
      await noteFailure('Not saved: the file could not be stored.');
      return;
    } finally {
      await file.remove();
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + settings.retention.viewOnceHours * 3_600_000);
    const rows = await db
      .insert(viewOnceCaptures)
      .values({
        id,
        workspaceId: session.workspaceId,
        sessionId: session.id,
        providerMessageId: message.providerMessageId,
        chatId: message.chatId,
        senderJid: message.sender ?? message.chatId,
        senderName: message.senderName,
        kind: held.kind,
        caption: held.caption,
        mimetype,
        storageKey: key,
        size,
        receivedAt: now,
        expiresAt,
      })
      .onConflictDoNothing()
      .returning();
    if (!rows[0]) {
      // Another delivery of the same message won the race. Its file is the one that counts.
      await bucket.remove(key).catch(() => undefined);
      return;
    }
    trace('saved');
    publish(ctx, {
      workspaceId: session.workspaceId,
      type: 'view_once',
      data: { sessionId: session.id, captureId: id },
    });
    await enqueueWebhookEvent(db, session.workspaceId, 'view_once.captured', {
      sessionId: session.id,
      captureId: id,
      chatId: message.chatId,
      from: message.sender,
      kind: held.kind,
      caption: held.caption,
      mimetype,
      size,
      receivedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    ctx.logger.warn(
      { err: describeError(err), sessionId: session.id, messageId: message.providerMessageId },
      'view once: not saved: an internal error',
    );
    if (key && bucket) await bucket.remove(key).catch(() => undefined);
  }
}

export async function listViewOnce(
  ctx: AppContext,
  workspaceId: string,
  filter: { sessionId?: string | undefined; chatId?: string | undefined },
): Promise<ViewOnceList> {
  const db = ctx.database.db;
  const rows = await db
    .select()
    .from(viewOnceCaptures)
    .where(
      and(
        eq(viewOnceCaptures.workspaceId, workspaceId),
        filter.sessionId ? eq(viewOnceCaptures.sessionId, filter.sessionId) : undefined,
        filter.chatId ? eq(viewOnceCaptures.chatId, filter.chatId) : undefined,
        gt(viewOnceCaptures.expiresAt, sql`now()`),
      ),
    )
    .orderBy(desc(viewOnceCaptures.receivedAt))
    .limit(300);
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  return {
    items: rows.map(toViewOnceItem),
    storageReady: (await bucketFor(ctx, workspaceId)) !== null,
    capturing: settings.retention.captureViewOnce,
  };
}

export async function getViewOnceRow(db: Executor, workspaceId: string, id: string): Promise<Row> {
  const rows = await db
    .select()
    .from(viewOnceCaptures)
    .where(
      and(
        eq(viewOnceCaptures.id, id),
        eq(viewOnceCaptures.workspaceId, workspaceId),
        gt(viewOnceCaptures.expiresAt, sql`now()`),
      ),
    )
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

/** Removes one saved file now, before it expires. */
export async function deleteViewOnce(
  ctx: AppContext,
  workspaceId: string,
  id: string,
): Promise<void> {
  const db = ctx.database.db;
  const row = await getViewOnceRow(db, workspaceId, id);
  if (row.storageKey) {
    const bucket = await bucketFor(ctx, workspaceId);
    if (bucket) await bucket.remove(row.storageKey);
  }
  await db.delete(viewOnceCaptures).where(eq(viewOnceCaptures.id, row.id));
}

/** Removes expired captures and their files. Returns how many were removed. */
export async function removeExpiredViewOnce(ctx: AppContext): Promise<number> {
  const db = ctx.database.db;
  const expired = await db
    .select()
    .from(viewOnceCaptures)
    .where(lt(viewOnceCaptures.expiresAt, sql`now()`))
    .limit(500);
  const buckets = new Map<string, Bucket | null>();
  let removed = 0;
  for (const row of expired) {
    if (row.storageKey) {
      if (!buckets.has(row.workspaceId))
        buckets.set(row.workspaceId, await bucketFor(ctx, row.workspaceId));
      try {
        await buckets.get(row.workspaceId)?.remove(row.storageKey);
      } catch (err) {
        ctx.logger.warn(
          { err: describeError(err), captureId: row.id },
          'Could not remove an expired view once file',
        );
        continue;
      }
    }
    await db.delete(viewOnceCaptures).where(eq(viewOnceCaptures.id, row.id));
    removed += 1;
  }
  return removed;
}

/** Removes every saved view once file of a workspace. Used by the manual purge. */
export async function purgeViewOnce(ctx: AppContext, workspaceId: string): Promise<number> {
  const db = ctx.database.db;
  const rows = await db
    .select()
    .from(viewOnceCaptures)
    .where(eq(viewOnceCaptures.workspaceId, workspaceId));
  const bucket = await bucketFor(ctx, workspaceId);
  for (const row of rows) {
    if (row.storageKey && bucket) await bucket.remove(row.storageKey).catch(() => undefined);
  }
  await db.delete(viewOnceCaptures).where(eq(viewOnceCaptures.workspaceId, workspaceId));
  return rows.length;
}
