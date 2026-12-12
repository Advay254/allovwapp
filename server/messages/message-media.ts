import type { SendableType } from '@allov/shared';

export type MediaSendType = 'image' | 'video' | 'document' | 'audio' | 'voice' | 'sticker';

export function isMediaType(type: SendableType): type is MediaSendType {
  return ['image', 'video', 'document', 'audio', 'voice', 'sticker'].includes(type);
}
import { AppError } from '../lib/app-error.js';
import { normalizeMimetype } from './message-media-detect.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { STICKER_INPUT_TYPES } from './message-sticker.js';

/** Stickers accept pictures, GIFs and short videos. Everything else is decided in message-media-detect. */
export function assertStickerMimetype(mimetype: string): void {
  if (!(STICKER_INPUT_TYPES as readonly string[]).includes(mimetype)) {
    throw new AppError('media_unsupported', {
      message: `A sticker cannot be made from ${mimetype || 'an unknown type'}. Use a picture, a GIF or a short video.`,
    });
  }
}

export { normalizeMimetype };

/** Voice notes must be labelled as Opus in Ogg for WhatsApp to play them as a voice note. */
export function providerMimetype(type: MediaSendType, mimetype: string): string {
  return type === 'voice' && mimetype === 'audio/ogg' ? 'audio/ogg; codecs=opus' : mimetype;
}

export function safeFileName(raw: string | undefined, fallback: string): string {
  const stripped = Array.from(raw ?? '')
    .filter((char) => char !== '/' && char !== '\\' && char.charCodeAt(0) > 31)
    .join('');
  const cleaned = stripped.trim().slice(0, 200);
  return cleaned || fallback;
}

export function fileNameFromUrl(url: string, fallback: string): string {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    return safeFileName(decodeURIComponent(last), fallback);
  } catch {
    return fallback;
  }
}

/** Downloads a file for sending. The address is checked, and size and time are limited. */
export async function downloadMedia(
  url: string,
  maxBytes: number,
): Promise<{ data: Buffer; mimetype: string }> {
  try {
    const response = await guardedRequest(url, {
      method: 'GET',
      headers: { 'User-Agent': 'AllovWapp', Accept: '*/*' },
      timeoutMs: 30_000,
      maxBytes,
      requireHttps: false,
      maxRedirects: 3,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new AppError('media_fetch_failed', {
        message: `The file address answered with status ${response.status}.`,
      });
    }
    const type = response.headers['content-type'];
    return {
      data: response.body,
      mimetype: normalizeMimetype(Array.isArray(type) ? type[0] : type),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof GuardError) {
      if (err.code === 'too_large') throw new AppError('media_too_large');
      throw new AppError('media_fetch_failed', { message: err.message });
    }
    throw err;
  }
}
