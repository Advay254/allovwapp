import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import { AppError } from '../lib/app-error.js';
import type { Bucket } from '../storage/storage-s3.js';

export interface ServeOptions {
  mimetype: string | null;
  range: string | undefined;
  disposition?: string;
  cache?: string;
}

const contentType = (mimetype: string | null): string =>
  (mimetype ?? 'application/octet-stream').split(';')[0] || 'application/octet-stream';

function baseHeaders(reply: FastifyReply, options: ServeOptions): FastifyReply {
  reply
    .header('content-type', contentType(options.mimetype))
    .header('accept-ranges', 'bytes')
    .header('cache-control', options.cache ?? 'private, no-store')
    .header('x-content-type-options', 'nosniff');
  if (options.disposition) reply.header('content-disposition', options.disposition);
  return reply;
}

/**
 * Serves a stored file with Range (206) and Content-Length, which video players need. Returns false
 * when storage could not give the file.
 */
export async function serveStored(
  reply: FastifyReply,
  bucket: Bucket,
  key: string,
  options: ServeOptions,
): Promise<boolean> {
  const stored = await bucket.get(key, options.range).catch(() => null);
  if (!stored?.body) return false;
  for (const name of ['content-length', 'content-range']) {
    const value = stored.headers.get(name);
    if (value) reply.header(name, value);
  }
  await baseHeaders(reply, options)
    .status(stored.status === 206 ? 206 : 200)
    .send(Readable.fromWeb(stored.body as never));
  return true;
}

/** One byte range of a file of a known size. Null means the whole file, false means unsatisfiable. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null | false {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : { start, end };
}

/** Serves a local file with the same range rules. */
export async function serveLocal(
  reply: FastifyReply,
  file: { size: number; read(start?: number, end?: number): Readable },
  options: ServeOptions,
): Promise<void> {
  const range = parseRange(options.range, file.size);
  if (range === false) {
    reply.header('content-range', `bytes */${file.size}`);
    throw new AppError('validation_failed', {
      statusCode: 416,
      message: 'That part of the file does not exist.',
    });
  }
  if (range) {
    reply.status(206).header('content-range', `bytes ${range.start}-${range.end}/${file.size}`);
  }
  reply.header('content-length', String(range ? range.end - range.start + 1 : file.size));
  await baseHeaders(reply, options).send(range ? file.read(range.start, range.end) : file.read());
}
