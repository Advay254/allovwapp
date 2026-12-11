import { describe, expect, it } from 'vitest';
import { resolveMedia, sniffMimetype } from '../messages/message-media-detect.js';

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(20)]);
const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(20)]);

describe('file type detection', () => {
  it('reads the type from the bytes', () => {
    expect(sniffMimetype(jpeg)).toBe('image/jpeg');
    expect(sniffMimetype(mp4)).toBe('video/mp4');
    expect(sniffMimetype(heic)).toBe('image/heic');
  });

  it('accepts a markdown file that the browser sent without a type', () => {
    const result = resolveMedia('document', Buffer.from('# Title\nbody text'), '', 'notes.md');
    expect(result).toMatchObject({ type: 'document', mimetype: 'text/markdown', note: null });
  });

  it('trusts the bytes over a wrong claimed type', () => {
    expect(resolveMedia('image', jpeg, 'application/octet-stream', 'photo').type).toBe('image');
  });

  it('sends a picture WhatsApp cannot show inline as a document with a note', () => {
    const result = resolveMedia('image', heic, 'image/heic', 'photo.heic');
    expect(result.type).toBe('document');
    expect(result.note).toMatch(/document/);
  });

  it('refuses programs with a plain reason', () => {
    expect(() => resolveMedia('document', Buffer.from('MZ'), '', 'setup.exe')).toThrow(/zip/);
  });
});
