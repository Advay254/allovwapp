import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { MessageDto, SendableType, Settings } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { messages } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { GuardError, assertPublicUrl } from '../lib/net-guard.js';
import { parsePhoneDigits, type Recipient } from '../lib/phone.js';
import { wake } from '../lib/wake.js';
import { getSessionRow } from '../sessions/session-service.js';
import { fingerprint, messageGuard } from './message-guard.js';
import { DEFAULT_STICKER_META } from './message-sticker.js';
import { resolveMedia } from './message-media-detect.js';
import { tooLargeError } from '../media/media-limit.js';
import { NO_STORAGE_NOTE, type UploadStore } from './message-uploads.js';
import {
  assertStickerMimetype,
  fileNameFromUrl,
  isMediaType,
  normalizeMimetype,
  safeFileName,
} from './message-media.js';
import { getMessageRow, toMessageDto, type MessageRow } from './message-store.js';

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

export function parseIdempotencyKey(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !KEY_PATTERN.test(raw)) {
    throw new AppError('validation_failed', {
      message:
        'The Idempotency-Key header must be 1 to 128 letters, digits, dots, hyphens, underscores or colons.',
    });
  }
  return raw;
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
  /** Required with `upload`. The bytes never go to the database. */
  uploads?: UploadStore | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
  placeName?: string | undefined;
  address?: string | undefined;
  contact?: { name: string; phone: string } | undefined;
  replyTo?: string | undefined;
  /** Text only: addresses to mention. Used by the group tag feature. */
  mentions?: string[] | undefined;
  /** Stickers only: a stored picture or video message to convert. */
  sourceMessageId?: string | undefined;
  stickerPack?: string | undefined;
  stickerAuthor?: string | undefined;
  simulate?: boolean | undefined;
  idempotencyKey?: string | undefined;
  maxMediaBytes: number;
  rules: Settings['messaging'];
}

function sha(...parts: Array<string | Buffer | undefined>): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(part ?? '');
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

interface Prepared {
  /** Set when a file goes as another kind than asked, for example a document. */
  type?: SendableType;
  text: string | null;
  mediaRef: string | null;
  mimetype: string | null;
  fileName: string | null;
  meta: Record<string, unknown> | null;
}

async function prepare(request: SendRequest): Promise<Prepared> {
  const text = request.text?.trim() ?? '';
  const caption = request.caption?.trim() ?? '';
  const blank: Prepared = {
    text: null,
    mediaRef: null,
    mimetype: null,
    fileName: null,
    meta: null,
  };

  if (request.type === 'text') {
    if (!text)
      throw new AppError('validation_failed', { message: 'Text messages need the field "text".' });
    if (request.url || request.upload) {
      throw new AppError('validation_failed', { message: 'Text messages cannot carry a file.' });
    }
    return {
      ...blank,
      text,
      meta: request.mentions && request.mentions.length > 0 ? { mentions: request.mentions } : null,
    };
  }
  if (request.type === 'location') {
    if (request.latitude === undefined || request.longitude === undefined) {
      throw new AppError('validation_failed', {
        message: 'A location needs "latitude" and "longitude".',
      });
    }
    return {
      ...blank,
      text: request.placeName ?? null,
      meta: {
        latitude: request.latitude,
        longitude: request.longitude,
        name: request.placeName ?? null,
        address: request.address ?? null,
      },
    };
  }
  if (request.type === 'contact') {
    const phone = request.contact
      ? parsePhoneDigits(request.contact.phone.replace(/[\s+()-]/g, ''))
      : null;
    if (!request.contact || !phone) {
      throw new AppError('validation_failed', {
        message:
          'A contact card needs "contact" with a name and a phone number in digits with the country code.',
      });
    }
    return { ...blank, text: request.contact.name, meta: { name: request.contact.name, phone } };
  }
  if (!isMediaType(request.type)) throw new AppError('validation_failed');
  const stickerMeta =
    request.type === 'sticker'
      ? {
          sticker: {
            pack: request.stickerPack?.trim() || DEFAULT_STICKER_META.pack,
            author: request.stickerAuthor?.trim() || DEFAULT_STICKER_META.author,
          },
        }
      : null;
  if (request.sourceMessageId) {
    if (request.type !== 'sticker' || request.url || request.upload) {
      throw new AppError('validation_failed', {
        message: 'A source message can only be used alone, to make a sticker.',
      });
    }
    return {
      ...blank,
      mediaRef: `message:${request.sourceMessageId}`,
      fileName: 'sticker.webp',
      meta: stickerMeta,
    };
  }
  if (!request.url && !request.upload) {
    throw new AppError('validation_failed', {
      message: `A ${request.type} needs a file, by "url" or as an upload.`,
    });
  }
  if (request.upload) {
    if (request.upload.data.length === 0)
      throw new AppError('validation_failed', { message: 'The file is empty.' });
    if (request.upload.data.length > request.maxMediaBytes)
      throw tooLargeError(request.maxMediaBytes);
    const fileName = safeFileName(request.fileName, request.type);
    if (request.type === 'sticker') {
      const mimetype = normalizeMimetype(request.upload.mimetype);
      assertStickerMimetype(mimetype);
      return {
        ...blank,
        text: caption || null,
        mediaRef: `upload:${fileName}`,
        mimetype,
        fileName,
        meta: stickerMeta,
      };
    }
    const resolved = resolveMedia(
      request.type,
      request.upload.data,
      request.upload.mimetype,
      fileName,
    );
    return {
      ...blank,
      type: resolved.type,
      text: caption || null,
      mediaRef: `upload:${fileName}`,
      mimetype: resolved.mimetype,
      fileName,
      meta: resolved.note ? { note: resolved.note } : null,
    };
  }
  const url = request.url ?? '';
  try {
    await assertPublicUrl(url, false);
  } catch (err) {
    if (err instanceof GuardError) throw new AppError('url_not_allowed', { message: err.message });
    throw err;
  }
  return {
    ...blank,
    text: caption || null,
    mediaRef: url,
    fileName: safeFileName(request.fileName, fileNameFromUrl(url, request.type)),
    meta: stickerMeta,
  };
}

/**
 * Checks a send request, applies the duplicate and bulk rules and queues the message. The worker
 * sends it later at its pace, with typing or recording shown first. The answer is the stored
 * message with the status "queued".
 */
export async function queueMessage(
  db: Executor,
  request: SendRequest,
): Promise<{ message: MessageDto; replay: boolean }> {
  if (request.sourceMessageId) await assertStickerSource(db, request);
  const prepared = await prepare(request);
  const content = fingerprint({
    type: request.type,
    text: prepared.text ?? undefined,
    mediaRef:
      prepared.mediaRef && !prepared.mediaRef.startsWith('upload:') ? prepared.mediaRef : undefined,
    data: request.upload?.data,
    extra: prepared.meta ? JSON.stringify(prepared.meta) : undefined,
  });
  const requestHash = sha(
    request.sessionId,
    request.to.chatId,
    content,
    request.replyTo,
    prepared.fileName ?? '',
  );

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

  let quotedProviderId: string | null = null;
  if (request.replyTo) {
    const target = await getMessageRow(db, request.workspaceId, request.replyTo);
    if (
      target.sessionId !== session.id ||
      target.chatId !== request.to.chatId ||
      !target.providerMessageId
    ) {
      throw new AppError('validation_failed', {
        message: 'The message to reply to is not in this chat.',
      });
    }
    quotedProviderId = target.providerMessageId;
  }

  const chatId = request.to.chatId;
  messageGuard.admit(session.id, chatId, content, request.rules);
  const id = randomUUID();
  let mediaKey: string | null = null;
  try {
    if (request.upload) {
      if (!request.uploads) throw new Error('No upload store was given.');
      mediaKey = await request.uploads.save(
        id,
        request.upload.data,
        prepared.mimetype ?? request.upload.mimetype,
        prepared.fileName ?? 'file',
      );
    }
    const rows = await db
      .insert(messages)
      .values({
        id,
        workspaceId: request.workspaceId,
        sessionId: session.id,
        direction: 'outbound',
        chatId,
        type: prepared.type ?? request.type,
        text: prepared.text,
        mediaRef: prepared.mediaRef,
        mediaKey,
        mediaNote: request.upload && !mediaKey ? NO_STORAGE_NOTE : null,
        mediaMimetype: prepared.mimetype,
        mediaFilename: prepared.fileName,
        mediaSize: request.upload?.data.length ?? null,
        quotedProviderId,
        meta: prepared.meta,
        simulate: request.simulate ?? true,
        status: 'queued',
        idempotencyKey: request.idempotencyKey ?? null,
        idempotencyHash: request.idempotencyKey ? requestHash : null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error('The message could not be stored.');
    wake('messages');
    return { message: toMessageDto(row), replay: false };
  } catch (err) {
    messageGuard.release(session.id, chatId, content);
    if (request.upload) await request.uploads?.discard(id, mediaKey);
    if ((err as { code?: string }).code === '23505' && request.idempotencyKey) {
      const earlier = await findByKey(db, request.workspaceId, request.idempotencyKey);
      if (earlier) return resolveReplay(earlier, requestHash);
    }
    throw err;
  }
}

/** The message to convert must be a picture, video or sticker received by this same session. */
async function assertStickerSource(db: Executor, request: SendRequest): Promise<void> {
  const source = await getMessageRow(db, request.workspaceId, request.sourceMessageId ?? '');
  const info = source.mediaInfo as { kind?: string } | null;
  if (
    source.sessionId !== request.sessionId ||
    source.deletedAt ||
    !info ||
    !['image', 'video', 'sticker'].includes(String(info.kind))
  ) {
    throw new AppError('validation_failed', {
      message: 'The source message must be a picture, video or sticker of this session.',
    });
  }
}

async function findByKey(
  db: Executor,
  workspaceId: string,
  key: string,
): Promise<MessageRow | undefined> {
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.idempotencyKey, key)))
    .limit(1);
  return rows[0];
}

function resolveReplay(
  row: MessageRow,
  requestHash: string,
): { message: MessageDto; replay: boolean } {
  if (row.idempotencyHash !== requestHash) throw new AppError('idempotency_conflict');
  return { message: toMessageDto(row), replay: true };
}
