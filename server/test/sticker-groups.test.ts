import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { parseGroupId, parseMember } from '../groups/group-service.js';
import { assertAllowedMimetype } from '../messages/message-media.js';
import { makeSticker, stickerExif } from '../messages/message-sticker.js';

const hasFfmpeg = (() => {
  try {
    execFileSync(process.env['FFMPEG_PATH'] || 'ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('stickers', () => {
  it('makes a 512 by 512 WebP with the pack name inside', async () => {
    const png = await sharp({
      create: { width: 300, height: 120, channels: 3, background: { r: 200, g: 30, b: 30 } },
    })
      .png()
      .toBuffer();
    const out = await makeSticker(png, 'image/png', { pack: 'My pack', author: 'Me' });
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 512, height: 512 });
    expect(out.includes(Buffer.from('My pack'))).toBe(true);
    expect(out.includes(Buffer.from('EXIF'))).toBe(true);
  });

  it('writes the exif length in the header', () => {
    const exif = stickerExif({ pack: 'a', author: 'b' });
    expect(exif.readUInt32LE(14)).toBe(exif.length - 22);
  });

  it('refuses a file that is not a picture', async () => {
    await expect(makeSticker(Buffer.from('not an image'), 'image/png')).rejects.toMatchObject({
      code: 'sticker_failed',
    });
  });

  it('accepts stickers from pictures and videos only', () => {
    expect(() => assertAllowedMimetype('sticker', 'image/gif')).not.toThrow();
    expect(() => assertAllowedMimetype('sticker', 'video/mp4')).not.toThrow();
    expect(() => assertAllowedMimetype('sticker', 'application/pdf')).toThrow();
  });

  it.runIf(hasFfmpeg)('turns a short video into an animated sticker', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'allov-test-'));
    try {
      const file = join(dir, 'in.mp4');
      execFileSync(
        process.env['FFMPEG_PATH'] || 'ffmpeg',
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=size=320x240:rate=15:duration=2',
          '-pix_fmt',
          'yuv420p',
          file,
        ],
        { stdio: 'ignore' },
      );
      const out = await makeSticker(readFileSync(file), 'video/mp4', { pack: 'Clip', author: 'T' });
      const meta = await sharp(out, { animated: true }).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.pages ?? 1).toBeGreaterThan(1);
      expect(out.length).toBeLessThan(1024 * 1024);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('group addresses', () => {
  it('accepts group addresses and refuses everything else', () => {
    expect(parseGroupId('120363000000000000@g.us')).toBe('120363000000000000@g.us');
    expect(parseGroupId(' 123456-789@g.us ')).toBe('123456-789@g.us');
    expect(() => parseGroupId('254712345678')).toThrow();
    expect(() => parseGroupId('x@g.us')).toThrow();
  });

  it('turns numbers and member addresses into addresses', () => {
    expect(parseMember('254712345678')).toBe('254712345678@s.whatsapp.net');
    expect(parseMember('+254712345678')).toBe('254712345678@s.whatsapp.net');
    expect(parseMember('98765432101@lid')).toBe('98765432101@lid');
    expect(() => parseMember('0712345678')).toThrow();
    expect(() => parseMember('abc')).toThrow();
  });
});
