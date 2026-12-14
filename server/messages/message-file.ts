import { largestFileBytes } from '../media/media-limit.js';
import { liveFile } from '../media/media-live.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import type { MediaInfo } from '../provider/provider-index.js';
import { bucketFor } from '../storage/storage-s3.js';
import type { MessageRow } from './message-store.js';

/** The bytes of a stored message's file: from the bucket, else from WhatsApp. */
export async function messageFile(ctx: AppContext, row: MessageRow): Promise<Buffer> {
  if (row.mediaKey) {
    const bucket = await bucketFor(ctx, row.workspaceId);
    const stored = bucket ? await bucket.get(row.mediaKey).catch(() => null) : null;
    if (stored) return Buffer.from(await stored.arrayBuffer());
  }
  if (!row.mediaInfo) throw new AppError('media_unavailable');
  const limit = await largestFileBytes(ctx, row.workspaceId);
  const file = await liveFile(row.id, row.sessionId, row.mediaInfo as unknown as MediaInfo, limit);
  const chunks: Buffer[] = [];
  for await (const chunk of file.read()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}
