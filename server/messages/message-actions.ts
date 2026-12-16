import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { keepsDeleted } from './message-deleted.js';
import { removeStoredMedia } from './message-media-store.js';
import type { MessageDto, PresenceState } from '@allov/shared';
import { messages } from '../db/schema.js';
import { markChatRead } from '../chats/chat-store.js';
import { publish } from '../events/event-bus.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { parseRecipient } from '../lib/phone.js';
import { wake } from '../lib/wake.js';
import type { MessageRef, ProviderConnection } from '../provider/provider-index.js';
import { connectionOf } from '../sessions/session-connections.js';
import { getSessionRow } from '../sessions/session-service.js';
import { getMessageRow, toMessageDto, type MessageRow } from './message-store.js';

/** WhatsApp only lets a message be edited for fifteen minutes after it was sent. */
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const READ_BATCH = 50;

export async function liveConnection(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
): Promise<ProviderConnection> {
  const session = await getSessionRow(ctx.database.db, workspaceId, sessionId);
  if (!session.linkedAt) throw new AppError('session_not_linked');
  const conn = session.status === 'connected' ? connectionOf(session.id) : null;
  if (!conn) {
    throw new AppError('session_not_connected', {
      message: `This session is "${session.status}", or this process does not hold its connection.`,
    });
  }
  return conn;
}

function refOf(row: MessageRow): MessageRef {
  if (!row.providerMessageId)
    throw new AppError('validation_failed', { message: 'That message was not sent yet.' });
  return {
    chatId: row.chatId,
    providerMessageId: row.providerMessageId,
    fromMe: row.direction === 'outbound',
    sender: row.sender,
  };
}

async function load(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
): Promise<MessageRow> {
  const row = await getMessageRow(ctx.database.db, workspaceId, messageId);
  if (row.sessionId !== sessionId) throw new AppError('not_found');
  return row;
}

function announce(ctx: AppContext, row: MessageRow): void {
  publish(ctx, {
    workspaceId: row.workspaceId,
    type: 'message',
    data: { sessionId: row.sessionId, chatId: row.chatId, messageId: row.id },
  });
}

/** An empty emoji removes the reaction. */
export async function reactTo(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
  emoji: string,
): Promise<MessageDto> {
  const row = await load(ctx, workspaceId, sessionId, messageId);
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  await conn.react(refOf(row), emoji);
  const rows = await ctx.database.db
    .update(messages)
    .set({
      meta: emoji
        ? sql`jsonb_set(coalesce(${messages.meta}, '{}'::jsonb), '{reactions}', coalesce(${messages.meta} -> 'reactions', '{}'::jsonb) || jsonb_build_object('me', ${emoji}::text), true)`
        : sql`case when ${messages.meta} ? 'reactions' then ${messages.meta} #- array['reactions', 'me'] else ${messages.meta} end`,
    })
    .where(eq(messages.id, row.id))
    .returning();
  await removeStoredMedia(ctx, workspaceId, [row.mediaKey]);
  announce(ctx, row);
  return toMessageDto(rows[0] ?? row);
}

export async function editMessage(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
  text: string,
): Promise<MessageDto> {
  const row = await load(ctx, workspaceId, sessionId, messageId);
  const sentAt = row.sentAt ?? row.createdAt;
  if (
    row.direction !== 'outbound' ||
    row.type !== 'text' ||
    row.deletedAt ||
    !['sent', 'delivered', 'read'].includes(row.status) ||
    Date.now() - sentAt.getTime() > EDIT_WINDOW_MS
  ) {
    throw new AppError('message_not_editable', {
      message: 'Only text you sent in the last 15 minutes can be edited.',
    });
  }
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  await conn.edit(refOf(row), text);
  const rows = await ctx.database.db
    .update(messages)
    .set({ text, editedAt: new Date() })
    .where(eq(messages.id, row.id))
    .returning();
  announce(ctx, row);
  return toMessageDto(rows[0] ?? row);
}

export async function deleteMessage(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
): Promise<MessageDto> {
  const row = await load(ctx, workspaceId, sessionId, messageId);
  if (row.direction !== 'outbound' || row.deletedAt) {
    throw new AppError('validation_failed', {
      message: 'Only a message you sent can be deleted for everyone.',
    });
  }
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  await conn.deleteForEveryone(refOf(row));
  const keep = await keepsDeleted(ctx, workspaceId, sessionId);
  const rows = await ctx.database.db
    .update(messages)
    .set(
      keep
        ? { deletedAt: new Date() }
        : { deletedAt: new Date(), text: null, mediaData: null, mediaInfo: null, mediaKey: null },
    )
    .where(eq(messages.id, row.id))
    .returning();
  announce(ctx, row);
  return toMessageDto(rows[0] ?? row);
}

/** Marks a chat as read on WhatsApp when the session is connected, and clears the unread badge. */
export async function readChat(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  chatId: string,
): Promise<{ marked: number }> {
  const db = ctx.database.db;
  const session = await getSessionRow(db, workspaceId, sessionId);
  let marked = 0;
  const conn = session.status === 'connected' ? connectionOf(session.id) : null;
  if (conn) {
    const unread = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, session.id),
          eq(messages.chatId, chatId),
          eq(messages.direction, 'inbound'),
          sql`${messages.readAt} is null`,
          sql`${messages.providerMessageId} is not null`,
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(READ_BATCH);
    if (unread.length > 0) {
      await conn.markRead(unread.map(refOf));
      await db
        .update(messages)
        .set({ status: 'read', readAt: new Date() })
        .where(
          inArray(
            messages.id,
            unread.map((row) => row.id),
          ),
        );
      marked = unread.length;
    }
  }
  await markChatRead(db, workspaceId, session.id, chatId);
  publish(ctx, { workspaceId, type: 'chat', data: { sessionId: session.id, chatId } });
  return { marked };
}

export async function setPresence(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  to: string,
  state: PresenceState,
): Promise<void> {
  const recipient = parseRecipient(to);
  if (!recipient) throw new AppError('invalid_phone_number');
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  await conn.sendPresence(recipient.chatId, state);
}

/** Puts a failed outgoing message back in the queue. */
export async function retryMessage(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  messageId: string,
): Promise<MessageDto> {
  const rows = await ctx.database.db
    .update(messages)
    .set({ status: 'queued', error: null, createdAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(messages.id, messageId),
        eq(messages.workspaceId, workspaceId),
        eq(messages.sessionId, sessionId),
        eq(messages.direction, 'outbound'),
        eq(messages.status, 'failed'),
        sql`${messages.deletedAt} is null`,
      ),
    )
    .returning();
  if (!rows[0]) {
    throw new AppError('validation_failed', {
      message: 'Only a failed message can be sent again.',
    });
  }
  wake('messages');
  return toMessageDto(rows[0]);
}
