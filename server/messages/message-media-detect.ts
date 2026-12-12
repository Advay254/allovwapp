import { AppError } from '../lib/app-error.js';
import type { MediaSendType } from './message-media.js';

/** Decides what a file really is from its bytes, then its name, then the type the sender claimed. */

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  '3gp': 'video/3gpp',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  amr: 'audio/amr',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  log: 'text/plain',
  apk: 'application/vnd.android.package-archive',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Windows and script launchers that WhatsApp refuses to carry. */
const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'com',
  'scr',
  'msi',
  'vbs',
  'ps1',
  'jar',
  'dll',
]);

/** Picture types WhatsApp shows inline. Others (heic, avif, gif as picture) go as documents. */
const INLINE_IMAGE = ['image/jpeg', 'image/png', 'image/webp'];
const INLINE_VIDEO = ['video/mp4', 'video/3gpp', 'video/quicktime'];
const INLINE_AUDIO = ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr'];

export function normalizeMimetype(raw: string | undefined | null): string {
  return (raw ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function extensionOf(fileName: string | null | undefined): string {
  const name = fileName ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** The type of a file from its first bytes, or empty when the bytes say nothing clear. */
export function sniffMimetype(data: Buffer): string {
  if (data.length < 12) return '';
  const head = data.subarray(0, 16);
  const ascii = (from: number, to: number): string => head.toString('latin1', from, to);
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 3) === 'GIF') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 4) === '%PDF') return 'application/pdf';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(0, 3) === 'ID3' || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0)) {
    return 'audio/mpeg';
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return 'video/webm';
  }
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1' || brand === 'msf1') {
      return brand === 'mif1' || brand === 'msf1' ? 'image/heif' : 'image/heic';
    }
    if (brand === 'avif') return 'image/avif';
    if (brand.startsWith('3gp')) return 'video/3gpp';
    if (brand === 'M4A ') return 'audio/mp4';
    return 'video/mp4';
  }
  return '';
}

export interface ResolvedMedia {
  type: MediaSendType;
  mimetype: string;
  /** A plain sentence when the file goes as a document instead of what was asked. */
  note: string | null;
}

/** The best type for a file: its bytes first, then its extension, then what the sender claimed. */
export function mimetypeFor(
  data: Buffer,
  claimed: string,
  fileName: string | null | undefined,
): string {
  const sniffed = sniffMimetype(data);
  if (sniffed) return sniffed;
  const byName = EXTENSION_TYPES[extensionOf(fileName)];
  if (byName) return byName;
  if (claimed && claimed !== 'application/octet-stream') return claimed;
  return 'application/octet-stream';
}

/**
 * Resolves what to send. Stickers keep their own rules and are not handled here. A picture, video
 * or audio file WhatsApp cannot play inline is sent as a document with a note, never refused.
 */
export function resolveMedia(
  requested: Exclude<MediaSendType, 'sticker'>,
  data: Buffer,
  claimed: string,
  fileName: string | null | undefined,
): ResolvedMedia {
  const ext = extensionOf(fileName);
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new AppError('media_unsupported', {
      message: `Files ending in .${ext} are not sent, because WhatsApp refuses programs and scripts. Put it in a zip file to send it.`,
    });
  }
  const mimetype = mimetypeFor(data, normalizeMimetype(claimed), fileName);
  const family = mimetype.split('/')[0];
  if (requested === 'document') return { type: 'document', mimetype, note: null };
  if (requested === 'image') {
    if (INLINE_IMAGE.includes(mimetype)) return { type: 'image', mimetype, note: null };
    return {
      type: 'document',
      mimetype,
      note: 'This picture format cannot be shown inline in WhatsApp, so it was sent as a document.',
    };
  }
  if (requested === 'video') {
    if (INLINE_VIDEO.includes(mimetype)) return { type: 'video', mimetype, note: null };
    return {
      type: 'document',
      mimetype,
      note: 'This video format cannot be played inline in WhatsApp, so it was sent as a document.',
    };
  }
  // audio and voice
  if (family === 'audio' && (INLINE_AUDIO.includes(mimetype) || requested === 'audio')) {
    return { type: requested, mimetype, note: null };
  }
  return {
    type: 'document',
    mimetype,
    note: 'This audio format cannot be played inline in WhatsApp, so it was sent as a document.',
  };
}
