import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { MessageDto, MessageList, MessageStatus, MessageType } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { messages } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';

export type MessageRow = typeof messages.$inferSelect;

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toMessageDto(row: MessageRow): MessageDto {
  return {
    id: row.id,
    sessionId: row.sessionId,
    direction: row.direction as MessageDto['direction'],
    chatId: row.chatId,
    type: row.type as MessageType,
    text: row.text,
    mediaRef: row.mediaRef && row.mediaRef.startsWith('upload:') ? null : row.mediaRef,
    hasMedia: row.mediaInfo !== null || row.mediaRef !== null,
    senderName: row.senderName,
    quoted: null,
    mediaKept: row.mediaKey !== null,
    mediaNote: row.mediaNote,
    mediaMimetype: row.mediaMimetype,
    mediaSize: row.mediaSize,
    mediaFilename: row.mediaFilename,
    quotedProviderId: row.quotedProviderId,
    emoji: row.emoji,
    sender: row.sender,
    meta: row.meta,
    providerMessageId: row.providerMessageId,
    status: row.status as MessageStatus,
    error: row.error,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt.toISOString(),
    sentAt: iso(row.sentAt),
    deliveredAt: iso(row.deliveredAt),
    readAt: iso(row.readAt),
    editedAt: iso(row.editedAt),
    deletedAt: iso(row.deletedAt),
    deleted: row.deletedAt !== null,
  };
}

export interface ListFilter {
  sessionId?: string | undefined;
  direction?: 'inbound' | 'outbound' | undefined;
  status?: MessageStatus | undefined;
  chat?: string | undefined;
  exactChat?: string | undefined;
  before?: string | undefined;
  limit: number;
}

function parseBefore(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new AppError('validation_failed', { message: 'The "before" value is not a valid time.' });
  }
  return date;
}

export async function listMessages(
  db: Executor,
  workspaceId: string,
  filter: ListFilter,
): Promise<MessageList> {
  const before = parseBefore(filter.before);
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, workspaceId),
        filter.sessionId ? eq(messages.sessionId, filter.sessionId) : undefined,
        filter.direction ? eq(messages.direction, filter.direction) : undefined,
        filter.status ? eq(messages.status, filter.status) : undefined,
        filter.exactChat ? eq(messages.chatId, filter.exactChat) : undefined,
        filter.chat
          ? sql`${messages.chatId} like ${`%${filter.chat.replace(/[%_\\]/g, '')}%`}`
          : undefined,
        before ? lt(messages.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(filter.limit);
  return {
    items: rows.map(toMessageDto),
    nextBefore:
      rows.length === filter.limit
        ? (rows[rows.length - 1]?.createdAt.toISOString() ?? null)
        : null,
  };
}

export async function getMessageRow(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<MessageRow> {
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

/** A stored message of a session, found by the id WhatsApp gave it. Null when not stored. */
export async function findByProviderId(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  providerMessageId: string,
): Promise<MessageRow | null> {
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, workspaceId),
        eq(messages.sessionId, sessionId),
        eq(messages.providerMessageId, providerMessageId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function getMessage(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<MessageDto> {
  return toMessageDto(await getMessageRow(db, workspaceId, id));
}

/** Messages of a workspace waiting to be sent. Uses the partial index on queued messages. */
export async function countQueued(db: Executor, workspaceId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, workspaceId),
        eq(messages.status, 'queued'),
        eq(messages.direction, 'outbound'),
      ),
    );
  return rows[0]?.n ?? 0;
}
