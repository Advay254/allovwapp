import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import { largestFileBytes } from '../media/media-limit.js';
import { liveFile } from '../media/media-live.js';
import { serveLocal, serveStored } from '../media/media-serve.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import type { MediaInfo } from '../provider/provider-index.js';
import { bucketFor } from '../storage/storage-s3.js';
import type { MessageRow } from './message-store.js';

/** Whether there is a file to give out. A deleted message keeps it only when a copy was kept. */
export function hasFile(row: MessageRow): boolean {
  if (row.deletedAt && !row.mediaKey) return false;
  return Boolean(row.mediaKey || row.mediaData || row.mediaInfo);
}

export function fileNameOf(row: MessageRow): string {
  return (row.mediaFilename ?? `file-${row.id}`).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

/** Streams the file of a message. The caller has already decided who may have it. */
export async function serveMessageFile(
  ctx: AppContext,
  reply: FastifyReply,
  row: MessageRow,
  range: string | undefined,
  { download }: { download: boolean },
): Promise<FastifyReply> {
  if (row.deletedAt && !row.mediaKey) throw new AppError('media_unavailable');
  const info = (row.mediaInfo ?? {
    kind: row.type,
    mimetype: row.mediaMimetype,
  }) as unknown as MediaInfo;
  const inline = !download && ['image', 'video', 'audio', 'sticker'].includes(info.kind);
  const options = {
    mimetype: info.mimetype ?? row.mediaMimetype,
    range,
    disposition: `${inline ? 'inline' : 'attachment'}; filename="${fileNameOf(row)}"`,
  };
  // The copy in storage comes first.
  if (row.mediaKey) {
    const bucket = await bucketFor(ctx, row.workspaceId);
    if (bucket && (await serveStored(reply, bucket, row.mediaKey, options))) return reply;
  }
  // Rows from before files left the database, until the move job has copied them.
  const legacy = row.mediaData;
  if (legacy) {
    await serveLocal(
      reply,
      {
        size: legacy.length,
        read: (start = 0, end = legacy.length - 1) =>
          Readable.from([legacy.subarray(start, end + 1)]),
      },
      options,
    );
    return reply;
  }
  if (!row.mediaInfo) throw new AppError('media_unavailable');
  const limit = await largestFileBytes(ctx, row.workspaceId);
  const file = await liveFile(row.id, row.sessionId, info, limit).catch((err: unknown) => {
    if (err instanceof AppError) throw err;
    throw new AppError('media_unavailable');
  });
  await serveLocal(reply, file, options);
  return reply;
}
