import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { chats, contacts, messages, statuses, viewOnceCaptures } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';

/**
 * One person can be seen under a phone address and a private (@lid) address. Everything kept under
 * the private one is moved to the phone one. Safe to run again. Returns true when something moved.
 */
export async function mergeChat(
  db: Executor,
  sessionId: string,
  from: string,
  to: string,
): Promise<boolean> {
  if (from === to) return false;
  return db.transaction(async (tx) => {
    const moved = await tx
      .update(messages)
      .set({ chatId: to })
      .where(and(eq(messages.sessionId, sessionId), eq(messages.chatId, from)))
      .returning({ id: messages.id });
    await tx
      .update(messages)
      .set({ sender: to })
      .where(and(eq(messages.sessionId, sessionId), eq(messages.sender, from)));
    await tx
      .update(statuses)
      .set({ senderJid: to })
      .where(and(eq(statuses.sessionId, sessionId), eq(statuses.senderJid, from)));
    await tx
      .update(viewOnceCaptures)
      .set({ chatId: to })
      .where(and(eq(viewOnceCaptures.sessionId, sessionId), eq(viewOnceCaptures.chatId, from)));
    await tx
      .update(viewOnceCaptures)
      .set({ senderJid: to })
      .where(and(eq(viewOnceCaptures.sessionId, sessionId), eq(viewOnceCaptures.senderJid, from)));
    const rows = await tx
      .select()
      .from(chats)
      .where(and(eq(chats.sessionId, sessionId), inArray(chats.chatId, [from, to])))
      .for('update');
    const old = rows.find((row) => row.chatId === from);
    if (!old) return moved.length > 0;
    const kept = rows.find((row) => row.chatId === to);
    const own = and(eq(chats.sessionId, sessionId), eq(chats.chatId, from));
    if (!kept) {
      await tx.update(chats).set({ chatId: to }).where(own);
      return true;
    }
    const newer = old.lastAt > kept.lastAt ? old : kept;
    const paused = [old.pausedUntil, kept.pausedUntil]
      .filter((value) => value !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    await tx.delete(chats).where(own);
    await tx
      .update(chats)
      .set({
        name: kept.name ?? old.name,
        lastText: newer.lastText,
        lastType: newer.lastType,
        lastDirection: newer.lastDirection,
        lastAt: newer.lastAt,
        unread: kept.unread + old.unread,
        messageCount: kept.messageCount + old.messageCount,
        pausedUntil: paused ?? null,
      })
      .where(and(eq(chats.sessionId, sessionId), eq(chats.chatId, to)));
    return true;
  });
}

/** Merges every duplicate that the known address pairs reveal. */
export async function mergeKnownDuplicates(ctx: AppContext): Promise<number> {
  const db = ctx.database.db;
  const pairs = await db
    .select({ sessionId: contacts.sessionId, lid: contacts.lid, to: contacts.canonicalId })
    .from(contacts)
    .where(
      sql`${contacts.lid} is not null and ${contacts.canonicalId} like '%@s.whatsapp.net' and (
        exists (select 1 from ${chats} where ${chats.sessionId} = ${contacts.sessionId} and ${chats.chatId} = ${contacts.lid})
        or exists (select 1 from ${messages} where ${messages.sessionId} = ${contacts.sessionId} and ${messages.chatId} = ${contacts.lid}))`,
    );
  let merged = 0;
  for (const pair of pairs) {
    if (pair.lid && (await mergeChat(db, pair.sessionId, pair.lid, pair.to))) merged += 1;
  }
  return merged;
}
