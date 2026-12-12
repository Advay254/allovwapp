import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { and, asc, desc, eq, gt, ilike, lt, or, sql } from 'drizzle-orm';
import type { ChatDto, ChatList } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { chats, contacts } from '../db/schema.js';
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
    'contacts',
    sql`workspace_id = ${workspaceId} and updated_at < ${cutoff}`,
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

export interface ContactInput {
  /** The address the library used: a phone address, or a private LID address. */
  jid: string;
  /** The private LID address, when the library gave both. */
  lid?: string | null;
  /** The phone address, when the library gave both. */
  phoneJid?: string | null;
  savedName?: string | null;
  pushName?: string | null;
}

/**
 * Remembers who WhatsApp told the session about. A known value is never replaced by none. When a
 * LID address and a phone address turn out to be one person, the two rows become one.
 */
export async function upsertContacts(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  list: ContactInput[],
): Promise<void> {
  for (const c of list) {
    const phoneJid = c.phoneJid ?? (c.jid.endsWith('@s.whatsapp.net') ? c.jid : null);
    const lid = c.lid ?? (c.jid.endsWith('@lid') ? c.jid : null);
    const canonicalId = phoneJid ?? c.jid;
    const phone = phoneJid ? (phoneJid.split('@')[0] ?? null) : null;
    if (phoneJid && lid) {
      // The earlier row kept under the private address is folded into the phone row.
      const earlier = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.sessionId, sessionId), eq(contacts.canonicalId, lid)))
        .limit(1);
      if (earlier[0]) {
        await db
          .delete(contacts)
          .where(and(eq(contacts.sessionId, sessionId), eq(contacts.canonicalId, lid)));
        c.savedName = c.savedName ?? earlier[0].savedName;
        c.pushName = c.pushName ?? earlier[0].pushName;
      }
    }
    await db
      .insert(contacts)
      .values({
        sessionId,
        workspaceId,
        canonicalId,
        phone,
        lid,
        savedName: c.savedName ?? null,
        pushName: c.pushName ?? null,
      })
      .onConflictDoUpdate({
        target: [contacts.sessionId, contacts.canonicalId],
        set: {
          phone: sql`coalesce(excluded.phone, ${contacts.phone})`,
          lid: sql`coalesce(excluded.lid, ${contacts.lid})`,
          savedName: sql`coalesce(excluded.saved_name, ${contacts.savedName})`,
          pushName: sql`coalesce(excluded.push_name, ${contacts.pushName})`,
          updatedAt: sql`now()`,
        },
      });
  }
}

export interface ContactRow {
  canonicalId: string;
  phone: string | null;
  lid: string | null;
  savedName: string | null;
  pushName: string | null;
}

/** One page of people (not groups) after the given id, in id order. */
export async function contactsPage(
  db: Executor,
  sessionId: string,
  after: string,
  limit: number,
): Promise<ContactRow[]> {
  return db
    .select({
      canonicalId: contacts.canonicalId,
      phone: contacts.phone,
      lid: contacts.lid,
      savedName: contacts.savedName,
      pushName: contacts.pushName,
    })
    .from(contacts)
    .where(
      and(
        eq(contacts.sessionId, sessionId),
        gt(contacts.canonicalId, after),
        sql`${contacts.canonicalId} not like '%@g.us'`,
      ),
    )
    .orderBy(asc(contacts.canonicalId))
    .limit(limit);
}
