import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { StatusItem, StatusList } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { statuses } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import type { InboundStatus, ProviderConnection } from '../provider/provider-index.js';
import { bucketFor, type Bucket } from '../storage/storage-s3.js';
import { getSettings } from '../settings/settings-store.js';
import { publish } from '../events/event-bus.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { readStream } from '../messages/message-inbound-media.js';

type Row = typeof statuses.$inferSelect;

const MAX_FILE_BYTES = 30 * 1024 * 1024;

export function toStatusItem(row: Row): StatusItem {
  return {
    id: row.id,
    sessionId: row.sessionId,
    senderJid: row.senderJid,
    senderName: row.senderName,
    type: row.type,
    text: row.text,
    mimetype: row.mimetype,
    size: row.size,
    hasFile: row.storageKey !== null,
    postedAt: row.postedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

/** Stores a posted status. The file goes to the bucket when one is set up. Returns the new row. */
export async function storeStatus(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  status: InboundStatus,
): Promise<Row | null> {
  const db = ctx.database.db;
  const settings = await getSettings(ctx).forWorkspace(session.workspaceId);
  const expiresAt = new Date(
    status.timestamp.getTime() + settings.retention.statusHours * 3_600_000,
  );
  if (expiresAt.getTime() <= Date.now()) return null;
  const rows = await db
    .insert(statuses)
    .values({
      workspaceId: session.workspaceId,
      sessionId: session.id,
      providerMessageId: status.providerMessageId,
      senderJid: status.senderJid,
      senderName: status.senderName,
      type: status.type,
      text: status.text,
      mimetype: status.media?.mimetype ?? null,
      size: status.media?.size ?? null,
      postedAt: status.timestamp,
      expiresAt,
    })
    .onConflictDoNothing()
    .returning();
  const row = rows[0];
  if (!row) return null;

  if (status.media && conn && (status.type === 'image' || status.type === 'video')) {
    const bucket = await bucketFor(ctx, session.workspaceId);
    if (bucket) await saveFile(ctx, db, bucket, conn, row, status);
  }
  const final =
    (await db.select().from(statuses).where(eq(statuses.id, row.id)).limit(1))[0] ?? row;
  publish(ctx, {
    workspaceId: session.workspaceId,
    type: 'status',
    data: { sessionId: session.id, statusId: row.id },
  });
  await enqueueWebhookEvent(db, session.workspaceId, 'status.received', {
    sessionId: session.id,
    statusId: row.id,
    from: status.senderJid,
    type: status.type,
    text: status.text,
    hasFile: final.storageKey !== null,
    timestamp: status.timestamp.toISOString(),
  });
  return final;
}

async function saveFile(
  ctx: AppContext,
  db: Executor,
  bucket: Bucket,
  conn: ProviderConnection,
  row: Row,
  status: InboundStatus,
): Promise<void> {
  if (!status.media) return;
  try {
    const data = await readStream(await conn.downloadMedia(status.media), MAX_FILE_BYTES);
    const extension = (status.media.mimetype ?? '').split('/')[1]?.split(';')[0] ?? 'bin';
    const key = `${row.workspaceId}/statuses/${row.id}.${extension.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin'}`;
    await bucket.put(key, data, status.media.mimetype ?? 'application/octet-stream');
    await db
      .update(statuses)
      .set({ storageKey: key, size: data.length })
      .where(eq(statuses.id, row.id));
  } catch (err) {
    ctx.logger.warn({ err: describeError(err), statusId: row.id }, 'Could not store a status file');
  }
}

export async function listStatuses(
  db: Executor,
  workspaceId: string,
  sessionId: string | undefined,
  storageReady: boolean,
): Promise<StatusList> {
  const rows = await db
    .select()
    .from(statuses)
    .where(
      and(
        eq(statuses.workspaceId, workspaceId),
        sessionId ? eq(statuses.sessionId, sessionId) : undefined,
        gt(statuses.expiresAt, sql`now()`),
      ),
    )
    .orderBy(desc(statuses.postedAt))
    .limit(300);
  const groups = new Map<string, StatusList['groups'][number]>();
  for (const row of rows) {
    const key = `${row.sessionId}|${row.senderJid}`;
    const item = toStatusItem(row);
    const group = groups.get(key);
    if (group) {
      group.items.push(item);
      if (!group.senderName && row.senderName) group.senderName = row.senderName;
    } else {
      groups.set(key, {
        senderJid: row.senderJid,
        senderName: row.senderName,
        latestAt: item.postedAt,
        items: [item],
      });
    }
  }
  return { groups: [...groups.values()], storageReady };
}

export async function getStatusRow(db: Executor, workspaceId: string, id: string): Promise<Row> {
  const rows = await db
    .select()
    .from(statuses)
    .where(
      and(
        eq(statuses.id, id),
        eq(statuses.workspaceId, workspaceId),
        gt(statuses.expiresAt, sql`now()`),
      ),
    )
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

/** Removes expired statuses and their files. Returns how many were removed. */
export async function removeExpiredStatuses(ctx: AppContext): Promise<number> {
  const db = ctx.database.db;
  const expired = await db
    .select()
    .from(statuses)
    .where(lt(statuses.expiresAt, sql`now()`))
    .limit(500);
  const buckets = new Map<string, Bucket | null>();
  for (const row of expired) {
    if (row.storageKey) {
      if (!buckets.has(row.workspaceId))
        buckets.set(row.workspaceId, await bucketFor(ctx, row.workspaceId));
      try {
        await buckets.get(row.workspaceId)?.remove(row.storageKey);
      } catch (err) {
        ctx.logger.warn(
          { err: describeError(err), statusId: row.id },
          'Could not remove an expired status file',
        );
        continue;
      }
    }
    await db.delete(statuses).where(eq(statuses.id, row.id));
  }
  return expired.length;
}

/** Removes every status of a workspace and its files. Used by the manual purge. */
export async function purgeStatuses(ctx: AppContext, workspaceId: string): Promise<number> {
  const db = ctx.database.db;
  const rows = await db.select().from(statuses).where(eq(statuses.workspaceId, workspaceId));
  const bucket = await bucketFor(ctx, workspaceId);
  for (const row of rows) {
    if (row.storageKey && bucket) await bucket.remove(row.storageKey).catch(() => undefined);
  }
  await db.delete(statuses).where(eq(statuses.workspaceId, workspaceId));
  return rows.length;
}
