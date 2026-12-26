import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { once } from '../media/media-spool.js';
import type { Bucket } from '../storage/storage-s3.js';
import { runFfmpeg } from '../tools/tool-ffmpeg.js';

/** A small still picture of a status file, made the first time it is asked for and then kept. */
export const thumbKey = (storageKey: string): string => `${storageKey}.thumb.webp`;

const MAX_SOURCE_BYTES = 30 * 1024 * 1024;

async function stored(bucket: Bucket, key: string): Promise<Buffer | null> {
  try {
    const response = await bucket.get(key);
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

async function frameOf(video: Buffer): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'thumb-'));
  try {
    const source = join(dir, 'video');
    const frame = join(dir, 'frame.jpg');
    await writeFile(source, video);
    await runFfmpeg(['-y', '-i', source, '-frames:v', '1', frame], 30);
    return await readFile(frame);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function statusThumb(
  bucket: Bucket,
  file: { storageKey: string; type: string; size: number | null },
): Promise<Buffer | null> {
  const key = thumbKey(file.storageKey);
  const kept = await stored(bucket, key);
  if (kept) return kept;
  if ((file.size ?? 0) > MAX_SOURCE_BYTES) return null;
  let made: Buffer | null = null;
  await once(key, async () => {
    const source = await stored(bucket, file.storageKey);
    if (!source) return;
    const picture = file.type === 'video' ? await frameOf(source) : source;
    made = await sharp(picture).rotate().resize(360, 360, { fit: 'cover' }).webp().toBuffer();
    await bucket.put(key, made, 'image/webp');
  });
  return made ?? (await stored(bucket, key));
}
