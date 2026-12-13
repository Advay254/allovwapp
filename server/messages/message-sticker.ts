import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '../lib/app-error.js';
import {
  conversion,
  DEFAULT_CONVERSION_LIMITS,
  runFfmpeg,
  type ConversionLimits,
} from '../tools/tool-ffmpeg.js';

/**
 * Turns a picture or a short video into a WhatsApp sticker: a 512 by 512 WebP with the pack and
 * author names stored inside it. Pictures use sharp. Videos and animated files use ffmpeg, which
 * is found as described in tools/tool-ffmpeg.ts.
 */

const SIZE = 512;
const MAX_STATIC_BYTES = 100 * 1024;
const MAX_ANIMATED_BYTES = 900 * 1024;
const MAX_SECONDS = 8;

export const STICKER_INPUT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/3gpp',
  'video/quicktime',
] as const;

export interface StickerMeta {
  pack: string;
  author: string;
}

export const DEFAULT_STICKER_META: StickerMeta = { pack: 'AllovWapp', author: 'Allovity' };

/** The block WhatsApp reads to show a pack name and author under a sticker. */
export function stickerExif(meta: StickerMeta): Buffer {
  const json = Buffer.from(
    JSON.stringify({
      'sticker-pack-id': randomBytes(16).toString('hex'),
      'sticker-pack-name': meta.pack,
      'sticker-pack-publisher': meta.author,
      emojis: [],
    }),
    'utf8',
  );
  const head = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const exif = Buffer.concat([head, json]);
  exif.writeUInt32LE(json.length, 14);
  return exif;
}

async function withExif(webp: Buffer, meta: StickerMeta): Promise<Buffer> {
  const { default: webpmux } = await import('node-webpmux');
  const image = new webpmux.Image();
  await image.load(webp);
  image.exif = stickerExif(meta);
  return image.save(null);
}

async function fromImage(data: Buffer): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const animated = await sharp(data, { animated: true }).metadata();
  const pages = animated.pages ?? 1;
  for (const quality of pages > 1 ? [60, 40, 25] : [80, 60, 40]) {
    const out = await sharp(data, { animated: pages > 1, limitInputPixels: 50_000_000 })
      .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality, effort: 4 })
      .toBuffer();
    if (out.length <= (pages > 1 ? MAX_ANIMATED_BYTES : MAX_STATIC_BYTES)) return out;
  }
  throw new AppError('sticker_failed', { message: 'The sticker is too big even at low quality.' });
}

async function fromVideo(data: Buffer, seconds: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'allov-sticker-'));
  try {
    const input = join(dir, 'in');
    const output = join(dir, 'out.webp');
    await writeFile(input, data);
    const filter =
      `fps=15,scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,` +
      `pad=${SIZE}:${SIZE}:(ow-iw)/2:(oh-ih)/2:color=black@0,format=yuva420p`;
    for (const quality of [50, 35, 20]) {
      await runFfmpeg(
        [
          '-y',
          '-i',
          input,
          '-t',
          String(MAX_SECONDS),
          '-vf',
          filter,
          '-an',
          '-loop',
          '0',
          '-c:v',
          'libwebp',
          '-q:v',
          String(quality),
          '-preset',
          'default',
          '-vsync',
          'vfr',
          output,
        ],
        seconds,
      );
      const out = await readFile(output);
      if (out.length <= MAX_ANIMATED_BYTES) return out;
    }
    throw new AppError('sticker_failed', {
      message: 'The video is too big for a sticker. Use a shorter or smaller clip.',
    });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Converts the file and stamps the pack and author into it. Throws sticker_failed. */
export async function makeSticker(
  data: Buffer,
  mimetype: string,
  meta: StickerMeta = DEFAULT_STICKER_META,
  limits: ConversionLimits = DEFAULT_CONVERSION_LIMITS,
): Promise<Buffer> {
  try {
    const webp = mimetype.startsWith('video/')
      ? await conversion(limits.maxConversions, () => fromVideo(data, limits.conversionSeconds))
      : await fromImage(data);
    return await withExif(webp, meta);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('sticker_failed');
  }
}
