import type { MessageType } from '@allov/shared';
import { bareJid } from '../lib/phone.js';
import type {
  DeliveryStatus,
  InboundStatus,
  MediaInfo,
  MediaKind,
  ProviderEvent,
  StatusUpdate,
} from './provider-types.js';

/** Turns the library's message objects into the normalized shapes. No library import here. */

type Loose = Record<string, unknown> | undefined | null;

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Walks through the wrappers around a message and notes whether it is view once. */
export function unwrapContent(message: Loose): {
  content: Record<string, unknown>;
  viewOnce: boolean;
} {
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
    const edited = obj(obj(current['editedMessage'])?.['message']);
    if (edited) {
      current = edited;
      continue;
    }
    const child = obj(obj(current['associatedChildMessage'])?.['message']);
    if (child) {
      current = child;
      continue;
    }
    const doc = obj(obj(current['documentWithCaptionMessage'])?.['message']);
    if (doc) {
      current = doc;
      continue;
    }
    break;
  }
  if (current['imageMessage'] && obj(current['imageMessage'])?.['viewOnce'] === true)
    viewOnce = true;
  if (current['videoMessage'] && obj(current['videoMessage'])?.['viewOnce'] === true)
    viewOnce = true;
  if (current['audioMessage'] && obj(current['audioMessage'])?.['viewOnce'] === true)
    viewOnce = true;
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

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value !== '' && Number.isFinite(Number(value)))
    return Number(value);
  if (value && typeof value === 'object' && 'toNumber' in value) {
    const fn = (value as { toNumber: unknown }).toNumber;
    if (typeof fn === 'function') return Number((fn as () => number).call(value));
  }
  return null;
}

/** Only the fields needed to download the file. Thumbnails and sidecars stay out of storage. */
const DESCRIPTOR_FIELDS = [
  'url',
  'directPath',
  'mediaKey',
  'mimetype',
  'fileSha256',
  'fileEncSha256',
];

function mediaOf(kind: MediaKind, part: Record<string, unknown>): MediaInfo {
  const descriptor: Record<string, unknown> = {};
  for (const field of DESCRIPTOR_FIELDS)
    if (part[field] !== undefined) descriptor[field] = part[field];
  return {
    kind,
    descriptor,
    mimetype: str(part['mimetype']),
    size: num(part['fileLength']),
    fileName: str(part['fileName']),
    seconds: num(part['seconds']),
  };
}

function contextOf(content: Record<string, unknown>): Record<string, unknown> | null {
  for (const value of Object.values(content)) {
    const part = obj(value);
    const context = obj(part?.['contextInfo']);
    if (context) return context;
  }
  return null;
}

function vcardName(vcard: string): string {
  const match = /^FN:(.+)$/m.exec(vcard);
  return (match?.[1] ?? '').trim().slice(0, 100);
}

function vcardPhone(vcard: string): string {
  const match = /waid=([0-9]+)|TEL[^:]*:([+0-9 ()-]+)/.exec(vcard);
  return (match?.[1] ?? match?.[2] ?? '').replace(/[^0-9]/g, '');
}

interface Parsed {
  type: MessageType;
  text: string | null;
  media: MediaInfo | null;
  meta: Record<string, unknown> | null;
}

function parseContent(content: Record<string, unknown>): Parsed | null {
  if (typeof content['conversation'] === 'string') {
    return { type: 'text', text: str(content['conversation']), media: null, meta: null };
  }
  const extended = obj(content['extendedTextMessage']);
  if (extended) return { type: 'text', text: str(extended['text']), media: null, meta: null };
  const image = obj(content['imageMessage']);
  if (image)
    return {
      type: 'image',
      text: str(image['caption']),
      media: mediaOf('image', image),
      meta: null,
    };
  // A round video note is stored like any other video.
  const video = obj(content['videoMessage']) ?? obj(content['ptvMessage']);
  if (video)
    return {
      type: 'video',
      text: str(video['caption']),
      media: mediaOf('video', video),
      meta: null,
    };
  const audio = obj(content['audioMessage']);
  if (audio) {
    return {
      type: audio['ptt'] === true ? 'voice' : 'audio',
      text: null,
      media: mediaOf('audio', audio),
      meta: null,
    };
  }
  const doc = obj(content['documentMessage']);
  if (doc)
    return {
      type: 'document',
      text: str(doc['caption']),
      media: mediaOf('document', doc),
      meta: null,
    };
  const sticker = obj(content['stickerMessage']);
  if (sticker)
    return { type: 'sticker', text: null, media: mediaOf('sticker', sticker), meta: null };
  const place = obj(content['locationMessage']) ?? obj(content['liveLocationMessage']);
  if (place) {
    return {
      type: 'location',
      text: str(place['name']),
      media: null,
      meta: {
        latitude: num(place['degreesLatitude']),
        longitude: num(place['degreesLongitude']),
        name: str(place['name']),
        address: str(place['address']),
      },
    };
  }
  const contact = obj(content['contactMessage']);
  if (contact) {
    const vcard = str(contact['vcard']) ?? '';
    const name = str(contact['displayName']) ?? vcardName(vcard);
    return {
      type: 'contact',
      text: name || null,
      media: null,
      meta: { name, phone: vcardPhone(vcard) },
    };
  }
  const many = obj(content['contactsArrayMessage']);
  if (many) {
    const list = Array.isArray(many['contacts']) ? many['contacts'] : [];
    const cards = list.slice(0, 20).map((entry) => {
      const vcard = str(obj(entry)?.['vcard']) ?? '';
      return {
        name: str(obj(entry)?.['displayName']) ?? vcardName(vcard),
        phone: vcardPhone(vcard),
      };
    });
    return {
      type: 'contact',
      text: cards[0]?.name || null,
      media: null,
      meta: { contacts: cards },
    };
  }
  return null;
}

const STATUS_JID = 'status@broadcast';

/** The two addresses of one person, when a message names both. */
function pairOf(id: string | null | undefined, alt: unknown) {
  if (!id || typeof alt !== 'string' || !alt) return null;
  const both = [bareJid(id), bareJid(alt)];
  const lid = both.find((jid) => jid.endsWith('@lid'));
  const phoneJid = both.find((jid) => jid.endsWith('@s.whatsapp.net'));
  return lid && phoneJid ? { lid, phoneJid } : null;
}

function phoneFirstOf(id: string | null | undefined, alt: unknown): string | null | undefined {
  return id?.endsWith('@lid') && typeof alt === 'string' && alt !== '' ? alt : id;
}

function parseStatus(
  key: Record<string, unknown>,
  message: Record<string, unknown>,
  content: Record<string, unknown>,
): InboundStatus | null {
  const id = str(key['id']);
  const sender =
    phoneFirstOf(str(key['participant']), key['participantAlt']) ?? str(message['participant']);
  if (!id || !sender || key['fromMe'] === true) return null;
  const parsed = parseContent(content);
  if (!parsed) return null;
  const type =
    parsed.type === 'image' || parsed.type === 'video' || parsed.type === 'text'
      ? parsed.type
      : parsed.type === 'audio' || parsed.type === 'voice'
        ? 'audio'
        : 'other';
  return {
    providerMessageId: id,
    senderJid: bareJid(sender),
    senderName: str(message['pushName']),
    timestamp: timestampOf(message['messageTimestamp']),
    type,
    text: parsed.text,
    media: parsed.media,
  };
}

/**
 * Turns one raw upsert entry into at most one normalized event. Protocol noise, broadcasts and
 * newsletters return null.
 */
export function normalizeUpsert(raw: unknown): ProviderEvent | null {
  const message = obj(raw);
  const key = obj(message?.['key']);
  if (!message || !key) return null;
  const remote = str(key['remoteJid']);
  const id = str(key['id']);
  if (!remote || !id) return null;
  const fromMe = key['fromMe'] === true;
  const { content, viewOnce: wrapped } = unwrapContent(obj(message['message']));

  if (remote === STATUS_JID) {
    const status = parseStatus(key, message, content);
    return status ? { kind: 'status.posted', status } : null;
  }
  if (remote.endsWith('@broadcast') || remote.endsWith('@newsletter')) return null;

  // Baileys 7 can address a person by a private @lid id and gives the phone address as an alternate.
  // Prefer the phone address so chats and senders keep one stable id.
  const chatId = bareJid(phoneFirstOf(remote, key['remoteJidAlt']) ?? remote);
  const participant = phoneFirstOf(str(key['participant']), key['participantAlt']);
  const sender = bareJid(participant ?? phoneFirstOf(remote, key['remoteJidAlt']) ?? remote);
  const timestamp = timestampOf(message['messageTimestamp']);

  const reaction = obj(content['reactionMessage']);
  if (reaction) {
    const target = str(obj(reaction['key'])?.['id']);
    if (!target) return null;
    return {
      kind: 'message.reaction',
      chatId,
      targetProviderId: target,
      emoji: typeof reaction['text'] === 'string' ? reaction['text'] : '',
      sender,
      fromMe,
      timestamp,
    };
  }

  const protocol = obj(content['protocolMessage']);
  if (protocol) {
    const target = str(obj(protocol['key'])?.['id']);
    const kind = num(protocol['type']);
    if (target && kind === 0)
      return { kind: 'message.deleted', chatId, providerMessageId: target, fromMe };
    if (target && kind === 14) {
      const edited = unwrapContent(obj(protocol['editedMessage'])).content;
      const parsed = parseContent(edited);
      if (parsed?.text) {
        return {
          kind: 'message.edited',
          chatId,
          providerMessageId: target,
          text: parsed.text,
          fromMe,
        };
      }
    }
    return null;
  }

  // A linked device gets view once as an empty placeholder: no content, only this flag.
  const readable = parseContent(content);
  const viewOnce = wrapped || (!readable && key['isViewOnce'] === true);
  const parsed =
    readable ??
    (viewOnce ? { type: 'view_once' as const, text: null, meta: null, media: null } : null);
  if (!parsed) return null;
  const context = contextOf(content);
  const quotedContent = obj(context?.['quotedMessage']);
  const quotedParts = quotedContent ? unwrapContent(quotedContent) : null;
  const quotedParsed = quotedParts ? parseContent(quotedParts.content) : null;
  const quoted = quotedParsed
    ? {
        sender: str(context?.['participant']) ?? null,
        type: quotedParts?.viewOnce ? ('view_once' as const) : quotedParsed.type,
        // A view once message is never repeated as text.
        text: quotedParts?.viewOnce ? null : (quotedParsed.text?.slice(0, 500) ?? null),
      }
    : null;
  const quotedKind =
    quotedParsed?.type === 'image' || quotedParsed?.type === 'video'
      ? quotedParsed.type
      : quotedParsed?.type === 'audio' || quotedParsed?.type === 'voice'
        ? ('audio' as const)
        : null;
  const quotedId = str(context?.['stanzaId']);
  const quotedViewOnce =
    quotedParts?.viewOnce && quotedKind && quotedParsed?.media && quotedId
      ? {
          providerMessageId: quotedId,
          sender: str(context?.['participant']) ?? null,
          kind: quotedKind,
          caption: quotedParsed.text,
          media: quotedParsed.media,
        }
      : null;
  const pairs = [
    pairOf(remote, key['remoteJidAlt']),
    pairOf(str(key['participant']), key['participantAlt']),
  ].filter((pair) => pair !== null);
  const heldKind =
    parsed.type === 'image' || parsed.type === 'video'
      ? parsed.type
      : parsed.type === 'audio' || parsed.type === 'voice'
        ? 'audio'
        : null;
  return {
    kind: 'message.received',
    message: {
      quoted,
      quotedViewOnce,
      pairs,
      providerMessageId: id,
      chatId,
      sender,
      senderName: fromMe ? null : str(message['pushName']),
      timestamp,
      type: viewOnce ? 'view_once' : parsed.type,
      // A view once message is metadata only: no text, no file.
      text: viewOnce ? null : parsed.text,
      viewOnce,
      fromMe,
      quotedProviderId: str(context?.['stanzaId']),
      meta: viewOnce ? null : parsed.meta,
      media: viewOnce ? null : parsed.media,
      viewOnceCapture:
        viewOnce && heldKind && parsed.media
          ? { kind: heldKind, caption: parsed.text, media: parsed.media }
          : null,
    },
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
