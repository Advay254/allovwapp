import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { and, asc, desc, eq, gt, ilike, lt, or, sql } from 'drizzle-orm';
import type { ChatDto, ChatList } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { chats, sessionContacts } from '../db/schema.js';
import { deleteInBatches } from '../lib/batch-delete.js';
import { isGroupJid, phoneFromJid } from '../lib/phone.js';

type Row = typeof chats.$inferSelect;

const PREVIEW_CHARS = 120;

export function toChatDto(row: Row): ChatDto {
  return {
    sessionId: row.sessionId,
    chatId: row.chatId,
    name: row.name,
    isGroup: row.isGroup,
    lastText: row.lastText,
    lastType: row.lastType,
    lastDirection: row.lastDirection,
    lastAt: row.lastAt.toISOString(),
    unread: row.unread,
    messageCount: row.messageCount,
  };
}

export interface ChatTouch {
  workspaceId: string;
  sessionId: string;
  chatId: string;
  name?: string | null;
  text: string | null;
  type: string;
  direction: 'inbound' | 'outbound';
  at: Date;
  /** Counts toward the unread badge. */
  unread: boolean;
}

/** Records the newest message of a chat, creating the chat on first sight. One statement. */
export async function touchChat(
  db: Executor,
  touch: ChatTouch,
): Promise<{ pausedUntil: Date | null }> {
  const preview = touch.text ? touch.text.slice(0, PREVIEW_CHARS) : null;
  const rows = await db
    .insert(chats)
    .values({
      sessionId: touch.sessionId,
      chatId: touch.chatId,
      workspaceId: touch.workspaceId,
      name: touch.name ?? null,
      isGroup: isGroupJid(touch.chatId),
      lastText: preview,
      lastType: touch.type,
      lastDirection: touch.direction,
      lastAt: touch.at,
      unread: touch.unread ? 1 : 0,
      messageCount: 1,
    })
    .onConflictDoUpdate({
      target: [chats.sessionId, chats.chatId],
      set: {
        lastText: sql`case when excluded.last_at >= ${chats.lastAt} then excluded.last_text else ${chats.lastText} end`,
        lastType: sql`case when excluded.last_at >= ${chats.lastAt} then excluded.last_type else ${chats.lastType} end`,
        lastDirection: sql`case when excluded.last_at >= ${chats.lastAt} then excluded.last_direction else ${chats.lastDirection} end`,
        lastAt: sql`greatest(${chats.lastAt}, excluded.last_at)`,
        unread: touch.unread ? sql`${chats.unread} + 1` : chats.unread,
        messageCount: sql`${chats.messageCount} + 1`,
        ...(touch.name ? { name: touch.name } : {}),
      },
    })
    .returning({ pausedUntil: chats.pausedUntil });
  return { pausedUntil: rows[0]?.pausedUntil ?? null };
}

/** Tells webhook listeners that a chat's own state changed: unread count, name or takeover pause. */
export async function announceChat(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  chatId: string,
  change: 'read' | 'paused' | 'resumed' | 'renamed',
): Promise<void> {
  const rows = await db
    .select()
    .from(chats)
    .where(
      and(
        eq(chats.workspaceId, workspaceId),
        eq(chats.sessionId, sessionId),
        eq(chats.chatId, chatId),
      ),
    )
    .limit(1);
  const chat = rows[0];
  if (!chat) return;
  await enqueueWebhookEvent(db, workspaceId, 'chat.updated', {
    sessionId,
    chatId,
    change,
    name: chat.name,
    unread: chat.unread,
    pausedUntil: chat.pausedUntil?.toISOString() ?? null,
    lastAt: chat.lastAt.toISOString(),
  });
}

export async function markChatRead(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  chatId: string,
): Promise<void> {
  const changed = await db
    .update(chats)
    .set({ unread: 0 })
    .where(
      and(
        eq(chats.workspaceId, workspaceId),
        eq(chats.sessionId, sessionId),
        eq(chats.chatId, chatId),
        sql`${chats.unread} > 0`,
      ),
    )
    .returning({ chatId: chats.chatId });
  if (changed.length > 0) await announceChat(db, workspaceId, sessionId, chatId, 'read');
}

export async function setChatName(
  db: Executor,
  sessionId: string,
  chatId: string,
  name: string,
): Promise<void> {
  const changed = await db
    .update(chats)
    .set({ name })
    .where(
      and(
        eq(chats.sessionId, sessionId),
        eq(chats.chatId, chatId),
        sql`${chats.name} is distinct from ${name}`,
      ),
    )
    .returning({ workspaceId: chats.workspaceId });
  if (changed[0]) await announceChat(db, changed[0].workspaceId, sessionId, chatId, 'renamed');
}

export async function listChats(
  db: Executor,
  workspaceId: string,
  filter: { sessionId: string; q?: string | undefined; before?: string | undefined; limit: number },
): Promise<ChatList> {
  const before = filter.before ? new Date(filter.before) : undefined;
  const term = filter.q?.replace(/[%_\\]/g, '').trim();
  const rows = await db
    .select()
    .from(chats)
    .where(
      and(
        eq(chats.workspaceId, workspaceId),
        eq(chats.sessionId, filter.sessionId),
        before && !Number.isNaN(before.getTime()) ? lt(chats.lastAt, before) : undefined,
        term
          ? or(
              ilike(chats.name, `%${term}%`),
              ilike(chats.chatId, `%${term}%`),
              ilike(chats.lastText, `%${term}%`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(chats.lastAt))
    .limit(filter.limit);
  return {
    items: rows.map(toChatDto),
    nextBefore:
      rows.length === filter.limit ? (rows[rows.length - 1]?.lastAt.toISOString() ?? null) : null,
  };
}

/** A readable label: the saved name, otherwise the number. */
export function chatLabel(chatId: string, name: string | null): string {
  return name ?? phoneFromJid(chatId) ?? chatId;
}

/** Pauses automation for one chat until the given time. Creates the chat when it is new. */
export async function pauseChat(
  db: Executor,
  chat: { workspaceId: string; sessionId: string; chatId: string },
  until: Date,
): Promise<void> {
  await db
    .insert(chats)
    .values({ ...chat, lastAt: new Date(), pausedUntil: until })
    .onConflictDoUpdate({ target: [chats.sessionId, chats.chatId], set: { pausedUntil: until } });
  await announceChat(db, chat.workspaceId, chat.sessionId, chat.chatId, 'paused');
}

export async function resumeChat(
  db: Executor,
  sessionId: string,
  chatId: string,
): Promise<boolean> {
  const rows = await db
    .update(chats)
    .set({ pausedUntil: null })
    .where(
      and(
        eq(chats.sessionId, sessionId),
        eq(chats.chatId, chatId),
        sql`${chats.pausedUntil} is not null`,
      ),
    )
    .returning({ workspaceId: chats.workspaceId });
  if (rows[0]) await announceChat(db, rows[0].workspaceId, sessionId, chatId, 'resumed');
  return rows.length > 0;
}

export async function resumeAllChats(db: Executor, sessionId: string): Promise<number> {
  const rows = await db
    .update(chats)
    .set({ pausedUntil: null })
    .where(and(eq(chats.sessionId, sessionId), sql`${chats.pausedUntil} is not null`))
    .returning({ chatId: chats.chatId });
  return rows.length;
}

export async function listPausedChats(
  db: Executor,
  sessionId: string,
): Promise<Array<{ chatId: string; until: Date }>> {
  const rows = await db
    .select({ chatId: chats.chatId, until: chats.pausedUntil })
    .from(chats)
    .where(and(eq(chats.sessionId, sessionId), sql`${chats.pausedUntil} > now()`))
    .orderBy(chats.pausedUntil)
    .limit(100);
  return rows.flatMap((row) => (row.until ? [{ chatId: row.chatId, until: row.until }] : []));
}

/** Removes chats and contacts that were last active before the cutoff. Returns the chats removed. */
export async function pruneChatData(
  db: Executor,
  workspaceId: string,
  cutoff: Date,
): Promise<number> {
  const removed = await deleteInBatches(
    db,
    'chats',
    sql`workspace_id = ${workspaceId} and last_at < ${cutoff}`,
  );
  await deleteInBatches(
    db,
    'session_contacts',
    sql`workspace_id = ${workspaceId} and seen_at < ${cutoff}`,
  );
  return removed;
}

export async function topChats(
  db: Executor,
  workspaceId: string,
  limit: number,
): Promise<
  Array<{ sessionId: string; chatId: string; name: string | null; messageCount: number }>
> {
  const rows = await db
    .select({
      sessionId: chats.sessionId,
      chatId: chats.chatId,
      name: chats.name,
      messageCount: chats.messageCount,
    })
    .from(chats)
    .where(eq(chats.workspaceId, workspaceId))
    .orderBy(desc(chats.messageCount))
    .limit(limit);
  return rows;
}

/** Removes every chat and contact of a workspace. Used by the manual purge. */
export async function purgeChatData(db: Executor, workspaceId: string): Promise<number> {
  return pruneChatData(db, workspaceId, new Date(Date.now() + 60_000));
}

/** Remembers contacts WhatsApp told the session about. A known name is never replaced by none. */
export async function upsertContacts(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  list: Array<{ jid: string; name: string | null }>,
): Promise<void> {
  for (let i = 0; i < list.length; i += 200) {
    const rows = list
      .slice(i, i + 200)
      .map((c) => ({ sessionId, workspaceId, jid: c.jid, name: c.name, seenAt: new Date() }));
    await db
      .insert(sessionContacts)
      .values(rows)
      .onConflictDoUpdate({
        target: [sessionContacts.sessionId, sessionContacts.jid],
        set: { name: sql`coalesce(excluded.name, ${sessionContacts.name})`, seenAt: sql`now()` },
      });
  }
}

/** One page of contacts after the given address, in address order. */
export async function contactsPage(
  db: Executor,
  sessionId: string,
  after: string,
  limit: number,
): Promise<Array<{ jid: string; name: string | null }>> {
  return db
    .select({ jid: sessionContacts.jid, name: sessionContacts.name })
    .from(sessionContacts)
    .where(and(eq(sessionContacts.sessionId, sessionId), gt(sessionContacts.jid, after)))
    .orderBy(asc(sessionContacts.jid))
    .limit(limit);
}
