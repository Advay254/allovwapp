import type { MessageType } from '@allov/shared';
import { bareJid } from '../lib/phone.js';
import type { DeliveryStatus, InboundMessage, StatusUpdate } from './provider-types.js';

/** Turns the library's message objects into the normalized shapes. No library import here. */

type Loose = Record<string, unknown> | undefined | null;

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Walks through the wrappers around a message and notes whether it is view once. */
export function unwrapContent(message: Loose): { content: Record<string, unknown>; viewOnce: boolean } {
  let current = obj(message) ?? {};
  let viewOnce = false;
  for (let depth = 0; depth < 6; depth += 1) {
    const eph = obj(obj(current['ephemeralMessage'])?.['message']);
    if (eph) {
      current = eph;
      continue;
    }
    const once =
      obj(obj(current['viewOnceMessage'])?.['message']) ??
      obj(obj(current['viewOnceMessageV2'])?.['message']) ??
      obj(obj(current['viewOnceMessageV2Extension'])?.['message']);
    if (once) {
      viewOnce = true;
      current = once;
      continue;
    }
    const doc = obj(obj(current['documentWithCaptionMessage'])?.['message']);
    if (doc) {
      current = doc;
      continue;
    }
    break;
  }
  if (current['imageMessage'] && obj(current['imageMessage'])?.['viewOnce'] === true) viewOnce = true;
  if (current['videoMessage'] && obj(current['videoMessage'])?.['viewOnce'] === true) viewOnce = true;
  if (current['audioMessage'] && obj(current['audioMessage'])?.['viewOnce'] === true) viewOnce = true;
  return { content: current, viewOnce };
}

function timestampOf(value: unknown): Date {
  let seconds = Number.NaN;
  if (typeof value === 'number') seconds = value;
  else if (typeof value === 'string') seconds = Number(value);
  else if (value && typeof value === 'object' && 'toNumber' in value) {
    const fn = (value as { toNumber: unknown }).toNumber;
    if (typeof fn === 'function') seconds = Number((fn as () => number).call(value));
  }
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
}

/** Returns null for messages that must be ignored: own messages, status posts, broadcasts. */
export function normalizeInbound(raw: unknown): InboundMessage | null {
  const message = obj(raw);
  const key = obj(message?.['key']);
  if (!message || !key) return null;
  if (key['fromMe'] === true) return null;
  const remote = str(key['remoteJid']);
  const id = str(key['id']);
  if (!remote || !id) return null;
  if (remote === 'status@broadcast' || remote.endsWith('@broadcast') || remote.endsWith('@newsletter')) {
    return null;
  }
  const { content, viewOnce } = unwrapContent(obj(message['message']));

  let type: MessageType = 'other';
  let text: string | null = null;
  if (typeof content['conversation'] === 'string') {
    type = 'text';
    text = str(content['conversation']);
  } else if (obj(content['extendedTextMessage'])) {
    type = 'text';
    text = str(obj(content['extendedTextMessage'])?.['text']);
  } else if (obj(content['imageMessage'])) {
    type = 'image';
    text = str(obj(content['imageMessage'])?.['caption']);
  } else if (obj(content['videoMessage'])) {
    type = 'video';
    text = str(obj(content['videoMessage'])?.['caption']);
  } else if (obj(content['audioMessage'])) {
    type = 'audio';
  } else if (obj(content['documentMessage'])) {
    type = 'document';
    text = str(obj(content['documentMessage'])?.['caption']);
  } else if (obj(content['stickerMessage'])) {
    type = 'sticker';
  } else if (Object.keys(content).length === 0) {
    // Protocol messages and empty envelopes carry nothing to report.
    return null;
  }

  const chatId = bareJid(remote);
  const participant = str(key['participant']);
  return {
    providerMessageId: id,
    chatId,
    sender: bareJid(participant ?? remote),
    timestamp: timestampOf(message['messageTimestamp']),
    type: viewOnce ? 'view_once' : type,
    // A view once message is metadata only: no text, no file.
    text: viewOnce ? null : text,
    viewOnce,
  };
}

/** Library status numbers: 0 error, 1 pending, 2 server ack, 3 delivered, 4 read, 5 played. */
export function mapStatusCode(code: unknown): DeliveryStatus | null {
  if (typeof code !== 'number') return null;
  if (code === 0) return 'failed';
  if (code === 2) return 'sent';
  if (code === 3) return 'delivered';
  if (code === 4 || code === 5) return 'read';
  return null;
}

export function normalizeStatusUpdate(raw: unknown): StatusUpdate | null {
  const entry = obj(raw);
  const key = obj(entry?.['key']);
  const update = obj(entry?.['update']);
  if (!key || !update || key['fromMe'] !== true) return null;
  const id = str(key['id']);
  const remote = str(key['remoteJid']);
  const status = mapStatusCode(update['status']);
  if (!id || !remote || !status) return null;
  return { providerMessageId: id, chatId: bareJid(remote), status };
}
