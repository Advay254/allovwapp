import { describe, expect, it } from 'vitest';
import { normalizeUpsert } from '../provider/provider-normalize.js';

const status = (message: unknown, key: Record<string, unknown> = {}) =>
  normalizeUpsert({
    key: {
      remoteJid: 'status@broadcast',
      id: 'S1',
      fromMe: false,
      participant: '254712345678@s.whatsapp.net',
      ...key,
    },
    pushName: 'Sam',
    messageTimestamp: 1_700_000_000,
    message,
  });

describe('statuses from the library', () => {
  it('maps a text status', () => {
    const event = status({ extendedTextMessage: { text: 'Hello all' } });
    expect(event?.kind).toBe('status.posted');
    if (event?.kind !== 'status.posted') return;
    expect(event.status).toMatchObject({
      type: 'text',
      text: 'Hello all',
      senderJid: '254712345678@s.whatsapp.net',
      senderName: 'Sam',
    });
  });

  it('maps a picture and a video status with their file', () => {
    const image = status({
      imageMessage: { mimetype: 'image/jpeg', mediaKey: 'a2V5', url: 'https://x', caption: 'Hi' },
    });
    const video = status({
      videoMessage: { mimetype: 'video/mp4', mediaKey: 'a2V5', url: 'https://x', seconds: 9 },
    });
    for (const [event, type] of [
      [image, 'image'],
      [video, 'video'],
    ] as const) {
      expect(event?.kind).toBe('status.posted');
      if (event?.kind !== 'status.posted') continue;
      expect(event.status.type).toBe(type);
      expect(event.status.media?.mimetype).toContain(type);
    }
  });

  it('uses the phone address when the poster is a private address', () => {
    const event = status(
      { extendedTextMessage: { text: 'x' } },
      { participant: '999@lid', participantAlt: '254700000001@s.whatsapp.net' },
    );
    expect(event?.kind === 'status.posted' && event.status.senderJid).toBe(
      '254700000001@s.whatsapp.net',
    );
  });

  it("ignores the account's own statuses", () => {
    expect(status({ extendedTextMessage: { text: 'mine' } }, { fromMe: true })).toBeNull();
  });
});
