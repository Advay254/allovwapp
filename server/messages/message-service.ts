import { createHash } from 'node:crypto';
import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { MessageDto, MessageList, MessageStatus, MessageType, SendableType } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { messages, webhookDeliveries } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { GuardError, assertPublicUrl } from '../lib/net-guard.js';
import { isGroupJid, type Recipient } from '../lib/phone.js';
import { wake } from '../lib/wake.js';
import { getSessionRow } from '../sessions/session-service.js';
import {
  AWAITING_REPLY_MS,
  ageInDays,
  evaluateSend,
  type SendClass,
} from './message-safety.js';
import {
  assertAllowedMimetype,
  fileNameFromUrl,
  normalizeMimetype,
  safeFileName,
} from './message-media.js';

type Row = typeof messages.$inferSelect;
const DAY_MS = 24 * 60 * 60 * 1000;

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toMessageDto(row: Row): MessageDto {
  return {
    id: row.id,
    sessionId: row.sessionId,
    direction: row.direction as MessageDto['direction'],
    chatId: row.chatId,
    type: row.type as MessageType,
    text: row.text,
    mediaRef: row.mediaRef,
    providerMessageId: row.providerMessageId,
    status: row.status as MessageStatus,
    error: row.error,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt.toISOString(),
    sentAt: iso(row.sentAt),
    deliveredAt: iso(row.deliveredAt),
    readAt: iso(row.readAt),
  };
}

export interface SendRequest {
  workspaceId: string;
  sessionId: string;
  to: Recipient;
  type: SendableType;
  text?: string | undefined;
  caption?: string | undefined;
  url?: string | undefined;
  fileName?: string | undefined;
  upload?: { data: Buffer; mimetype: string } | undefined;
  idempotencyKey?: string | undefined;
  maxMediaBytes: number;
}

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

export function parseIdempotencyKey(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !KEY_PATTERN.test(raw)) {
    throw new AppError('validation_failed', {
      message: 'The Idempotency-Key header must be 1 to 128 letters, digits, dots, hyphens, underscores or colons.',
    });
  }
  return raw;
}

function sha(...parts: Array<string | Buffer | undefined>): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(part ?? '');
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

/**
 * Checks a send request, applies the safety rules and queues the message. The worker sends it
 * later at a human pace. The answer is the stored message with the status "queued".
 */
export async function queueMessage(
  db: Executor,
  request: SendRequest,
): Promise<{ message: MessageDto; replay: boolean }> {
  const text = request.text?.trim() ?? '';
  const caption = request.caption?.trim() ?? '';
  let mediaRef: string | null = null;
  let fileName = '';
  let mimetype = '';

  if (request.type === 'text') {
    if (!text) throw new AppError('validation_failed', { message: 'Text messages need the field "text".' });
    if (request.url || request.upload) {
      throw new AppError('validation_failed', { message: 'Text messages cannot carry a file.' });
    }
  } else {
    if (!request.url && !request.upload) {
      throw new AppError('validation_failed', { message: `A ${request.type} needs a file, by "url" or as an upload.` });
    }
    if (request.upload) {
      if (request.upload.data.length === 0) throw new AppError('validation_failed', { message: 'The file is empty.' });
      if (request.upload.data.length > request.maxMediaBytes) throw new AppError('media_too_large');
      mimetype = normalizeMimetype(request.upload.mimetype);
      assertAllowedMimetype(request.type, mimetype);
      fileName = safeFileName(request.fileName, request.type);
      mediaRef = `upload:${fileName}`;
    } else if (request.url) {
      try {
        await assertPublicUrl(request.url, false);
      } catch (err) {
        if (err instanceof GuardError) throw new AppError('url_not_allowed', { message: err.message });
        throw err;
      }
      fileName = safeFileName(request.fileName, fileNameFromUrl(request.url, request.type));
      mediaRef = request.url;
    }
  }

  const requestHash = sha(
    request.sessionId, request.to.chatId, request.type, text, caption, mediaRef ?? '', fileName,
    request.upload?.data,
  );
  const fingerprint = sha(request.type, text, caption, mediaRef ?? '', request.upload?.data);

  if (request.idempotencyKey) {
    const earlier = await findByKey(db, request.workspaceId, request.idempotencyKey);
    if (earlier) return resolveReplay(earlier, requestHash);
  }

  const session = await getSessionRow(db, request.workspaceId, request.sessionId);
  if (!session.linkedAt) throw new AppError('session_not_linked');
  if (!['connected', 'connecting', 'reconnecting'].includes(session.status)) {
    throw new AppError('session_not_connected', {
      message: `This session is "${session.status}". Connect it first, then send.`,
    });
  }

  const now = Date.now();
  const chatId = request.to.chatId;
  const recent = await db
    .select({
      at: messages.createdAt,
      sendClass: messages.sendClass,
      chatId: messages.chatId,
      fingerprint: messages.fingerprint,
    })
    .from(messages)
    .where(
      and(
        eq(messages.sessionId, session.id),
        eq(messages.direction, 'outbound'),
        sql`${messages.status} <> 'failed'`,
        gt(messages.createdAt, new Date(now - AWAITING_REPLY_MS)),
      ),
    )
    .orderBy(messages.createdAt)
    .limit(5000);
  const queuedRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.sessionId, session.id), eq(messages.direction, 'outbound'), eq(messages.status, 'queued')));
  const lastInbound = await db
    .select({ at: sql<Date | null>`max(${messages.createdAt})` })
    .from(messages)
    .where(and(eq(messages.sessionId, session.id), eq(messages.direction, 'inbound'), eq(messages.chatId, chatId)));
  const heard = lastInbound[0]?.at ? new Date(lastInbound[0].at).getTime() : null;
  const recipientClass: SendClass = isGroupJid(chatId)
    ? 'group'
    : heard === null
      ? 'first'
      : now - heard < DAY_MS
        ? 'reply'
        : 'known';

  const verdict = evaluateSend({
    now,
    ageDays: ageInDays(session.linkedAt, now),
    recipientClass,
    outbound: recent.map((row) => ({
      at: row.at.getTime(),
      sendClass: row.sendClass,
      chatId: row.chatId,
      fingerprint: row.fingerprint,
    })),
    queued: Number(queuedRows[0]?.n ?? 0),
    chatId,
    fingerprint,
  });
  if (!verdict.ok) {
    throw new AppError(verdict.code, {
      message: verdict.message,
      ...(verdict.retryAfterSeconds > 0 ? { headers: { 'Retry-After': String(verdict.retryAfterSeconds) } } : {}),
    });
  }

  try {
    const rows = await db
      .insert(messages)
      .values({
        workspaceId: request.workspaceId,
        sessionId: session.id,
        direction: 'outbound',
        chatId,
        type: request.type,
        text: request.type === 'text' ? text : caption || null,
        mediaRef,
        mediaData: request.upload?.data ?? null,
        mediaMimetype: mimetype || null,
        mediaFilename: fileName || null,
        status: 'queued',
        sendClass: recipientClass,
        fingerprint,
        idempotencyKey: request.idempotencyKey ?? null,
        idempotencyHash: request.idempotencyKey ? requestHash : null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error('The message could not be stored.');
    wake('messages');
    return { message: toMessageDto(row), replay: false };
  } catch (err) {
    if ((err as { code?: string }).code === '23505' && request.idempotencyKey) {
      const earlier = await findByKey(db, request.workspaceId, request.idempotencyKey);
      if (earlier) return resolveReplay(earlier, requestHash);
    }
    throw err;
  }
}

async function findByKey(db: Executor, workspaceId: string, key: string): Promise<Row | undefined> {
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.idempotencyKey, key)))
    .limit(1);
  return rows[0];
}

function resolveReplay(row: Row, requestHash: string): { message: MessageDto; replay: boolean } {
  if (row.idempotencyHash !== requestHash) throw new AppError('idempotency_conflict');
  return { message: toMessageDto(row), replay: true };
}

export interface ListFilter {
  sessionId?: string | undefined;
  direction?: 'inbound' | 'outbound' | undefined;
  status?: MessageStatus | undefined;
  chat?: string | undefined;
  before?: string | undefined;
  limit: number;
}

export async function listMessages(db: Executor, workspaceId: string, filter: ListFilter): Promise<MessageList> {
  let before: Date | undefined;
  if (filter.before) {
    before = new Date(filter.before);
    if (Number.isNaN(before.getTime())) throw new AppError('validation_failed', { message: 'The "before" value is not a valid time.' });
  }
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.workspaceId, workspaceId),
        filter.sessionId ? eq(messages.sessionId, filter.sessionId) : undefined,
        filter.direction ? eq(messages.direction, filter.direction) : undefined,
        filter.status ? eq(messages.status, filter.status) : undefined,
        filter.chat ? sql`${messages.chatId} like ${`%${filter.chat.replace(/[%_\\]/g, '')}%`}` : undefined,
        before ? lt(messages.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(filter.limit);
  return {
    items: rows.map(toMessageDto),
    nextBefore: rows.length === filter.limit ? (rows[rows.length - 1]?.createdAt.toISOString() ?? null) : null,
  };
}

export async function getMessage(db: Executor, workspaceId: string, id: string): Promise<MessageDto> {
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return toMessageDto(rows[0]);
}

/** Part of the retention job: messages and the webhook events that carry their text. */
export async function pruneMessages(
  db: Executor,
  retentionDays: number,
): Promise<{ messages: number; deliveries: number }> {
  const cutoff = sql`now() - make_interval(days => ${retentionDays})`;
  const oldMessages = await db
    .delete(messages)
    .where(sql`${messages.createdAt} < ${cutoff}`)
    .returning({ id: messages.id });
  const oldDeliveries = await db
    .delete(webhookDeliveries)
    .where(sql`${webhookDeliveries.createdAt} < ${cutoff}`)
    .returning({ id: webhookDeliveries.id });
  return { messages: oldMessages.length, deliveries: oldDeliveries.length };
}
