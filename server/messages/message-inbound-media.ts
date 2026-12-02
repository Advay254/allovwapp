import { Readable } from 'node:stream';
import { AppError } from '../lib/app-error.js';
import { connectionOf } from '../sessions/session-connections.js';
import type { MediaInfo } from '../provider/provider-index.js';

/** Reads a download into memory, refusing anything bigger than the limit. */
export async function readStream(stream: AsyncIterable<Buffer>, maxBytes: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('The file is larger than the allowed size.');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** Opens a received file for streaming. Needs the live connection of that session. */
export async function openInboundMedia(sessionId: string, info: MediaInfo): Promise<Readable> {
  const conn = connectionOf(sessionId);
  if (!conn) {
    throw new AppError('session_not_connected', {
      message:
        'The session must be connected to fetch this file, and this process has no connection.',
    });
  }
  try {
    return Readable.from(await conn.downloadMedia(info));
  } catch {
    throw new AppError('media_unavailable');
  }
}
