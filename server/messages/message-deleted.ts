import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { messages, systemMeta } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { removeStoredMedia } from './message-media-store.js';

export type KeepChoice = 'inherit' | 'on' | 'off';
const key = (sessionId: string) => `keepdeleted:${sessionId}`;

export async function sessionKeepChoice(db: Executor, sessionId: string): Promise<KeepChoice> {
  const [row] = await db
    .select({ value: systemMeta.value })
    .from(systemMeta)
    .where(eq(systemMeta.key, key(sessionId)))
    .limit(1);
  return row?.value === 'on' || row?.value === 'off' ? row.value : 'inherit';
}

export async function setSessionKeepChoice(db: Executor, sessionId: string, value: KeepChoice) {
  if (value === 'inherit') {
    await db.delete(systemMeta).where(eq(systemMeta.key, key(sessionId)));
    return;
  }
  await db
    .insert(systemMeta)
    .values({ key: key(sessionId), value })
    .onConflictDoUpdate({ target: systemMeta.key, set: { value } });
}

/** The session choice wins; otherwise the workspace setting (on by default). */
export async function keepsDeleted(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
): Promise<boolean> {
  const choice = await sessionKeepChoice(ctx.database.db, sessionId);
  if (choice !== 'inherit') return choice === 'on';
  return (await getSettings(ctx).forWorkspace(workspaceId)).messaging.keepDeleted;
}

const kept = (workspaceId: string) =>
  and(
    eq(messages.workspaceId, workspaceId),
    isNotNull(messages.deletedAt),
    sql`(${messages.text} is not null or ${messages.mediaKey} is not null)`,
  );

export async function countKept(db: Executor, workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(messages)
    .where(kept(workspaceId));
  return Number(row?.n ?? 0);
}

/** Removes the content and files of every kept deleted message. The rows stay as plain markers. */
export async function purgeKept(ctx: AppContext, workspaceId: string): Promise<number> {
  const db = ctx.database.db;
  const files = await db.select({ key: messages.mediaKey }).from(messages).where(kept(workspaceId));
  const rows = await db
    .update(messages)
    .set({ text: null, mediaInfo: null, mediaData: null, mediaKey: null })
    .where(kept(workspaceId))
    .returning({ id: messages.id });
  await removeStoredMedia(
    ctx,
    workspaceId,
    files.map((f) => f.key),
  );
  return rows.length;
}
