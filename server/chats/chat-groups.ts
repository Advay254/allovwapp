import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { chats } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import type { ProviderConnection } from '../provider/provider-index.js';
import { setChatName } from './chat-store.js';

/** A group chat shows its subject and size. Both are cached and read again after six hours. */

const STALE_MS = 6 * 60 * 60 * 1000;

export async function setGroupInfo(
  ctx: AppContext,
  session: { id: string },
  info: { groupId: string; subject: string | null; members: number | null },
): Promise<void> {
  const db = ctx.database.db;
  if (info.subject) await setChatName(db, session.id, info.groupId, info.subject);
  if (info.members) {
    await db
      .update(chats)
      .set({ memberCount: info.members })
      .where(and(eq(chats.sessionId, session.id), eq(chats.chatId, info.groupId)));
  }
}

export async function refreshGroupInfo(
  ctx: AppContext,
  session: { id: string },
  conn: ProviderConnection | null,
  groupId: string,
): Promise<void> {
  if (!conn) return;
  try {
    // Claiming the row first means a burst of messages asks WhatsApp once.
    const due = await ctx.database.db
      .update(chats)
      .set({ infoCheckedAt: new Date() })
      .where(
        and(
          eq(chats.sessionId, session.id),
          eq(chats.chatId, groupId),
          or(isNull(chats.infoCheckedAt), lt(chats.infoCheckedAt, new Date(Date.now() - STALE_MS))),
        ),
      )
      .returning({ chatId: chats.chatId });
    if (due.length === 0) return;
    const details = await conn.groupDetails(groupId);
    await setGroupInfo(ctx, session, {
      groupId,
      subject: details.subject || null,
      members: details.size || null,
    });
  } catch (err) {
    ctx.logger.warn({ err: describeError(err) }, 'Could not read a group name');
  }
}
