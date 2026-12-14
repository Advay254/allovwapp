import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { sessions, viewOnceCaptures } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { normalizeUpsert } from '../provider/provider-normalize.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import { getSettings } from '../settings/settings-store.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

// The bucket is replaced by one in memory, so the test needs no storage service.
const files = new Map<string, Buffer>();
vi.mock('../storage/storage-s3.js', async (original) => ({
  ...(await original<typeof import('../storage/storage-s3.js')>()),
  bucketFor: async () => ({
    async put(key: string, body: Buffer | Blob) {
      const data = body instanceof Blob ? Buffer.from(await body.arrayBuffer()) : body;
      files.set(key, data);
    },
    async get(key: string) {
      return new Response(files.get(key));
    },
    async remove(key: string) {
      files.delete(key);
    },
  }),
}));

const { captureViewOnce, listViewOnce, removeExpiredViewOnce, purgeViewOnce, deleteViewOnce } =
  await import('../view-once/view-once-service.js');

describe('view once messages from the library', () => {
  const upsert = (message: unknown) =>
    normalizeUpsert({
      key: { remoteJid: '254712345678@s.whatsapp.net', id: 'ABC', fromMe: false },
      pushName: 'Sam',
      messageTimestamp: 1_700_000_000,
      message,
    });

  it('keeps the message metadata only and hands over the file to save', () => {
    const event = upsert({
      viewOnceMessageV2: {
        message: {
          imageMessage: {
            url: 'https://mmg.whatsapp.net/x',
            mimetype: 'image/jpeg',
            caption: 'secret',
            mediaKey: 'a2V5',
            fileLength: 1234,
            viewOnce: true,
          },
        },
      },
    });
    expect(event?.kind).toBe('message.received');
    if (event?.kind !== 'message.received') return;
    expect(event.message).toMatchObject({
      type: 'view_once',
      text: null,
      media: null,
      viewOnce: true,
    });
    expect(event.message.viewOnceCapture).toMatchObject({ kind: 'image', caption: 'secret' });
    expect(event.message.viewOnceCapture?.media.mimetype).toBe('image/jpeg');
  });

  it('maps video and voice notes, and ignores ordinary pictures', () => {
    const video = upsert({
      viewOnceMessage: {
        message: { videoMessage: { mimetype: 'video/mp4', mediaKey: 'a2V5', viewOnce: true } },
      },
    });
    const voice = upsert({
      audioMessage: {
        mimetype: 'audio/ogg; codecs=opus',
        mediaKey: 'a2V5',
        ptt: true,
        viewOnce: true,
      },
    });
    const plain = upsert({ imageMessage: { mimetype: 'image/jpeg', mediaKey: 'a2V5' } });
    const kinds = [video, voice, plain].map((e) =>
      e?.kind === 'message.received' ? (e.message.viewOnceCapture?.kind ?? null) : 'none',
    );
    expect(kinds).toEqual(['video', 'audio', null]);
  });
});

describe('view once wrappers and chat kinds', () => {
  const upsert = (message: unknown, key: Record<string, unknown> = {}) =>
    normalizeUpsert({
      key: { remoteJid: '254712345678@s.whatsapp.net', id: 'W1', fromMe: false, ...key },
      pushName: 'Sam',
      messageTimestamp: 1_700_000_000,
      message,
    });
  const image = { imageMessage: { mimetype: 'image/jpeg', mediaKey: 'a2V5', viewOnce: true } };
  const kindOf = (event: ReturnType<typeof upsert>) =>
    event?.kind === 'message.received' ? (event.message.viewOnceCapture?.kind ?? null) : 'none';

  it('reads the V2 extension wrapper', () => {
    expect(kindOf(upsert({ viewOnceMessageV2Extension: { message: image } }))).toBe('image');
  });

  it('reads a view once inside an ephemeral message', () => {
    expect(
      kindOf(upsert({ ephemeralMessage: { message: { viewOnceMessageV2: { message: image } } } })),
    ).toBe('image');
  });

  it('reads one in a group, with the sender kept', () => {
    const event = upsert(
      { viewOnceMessage: { message: image } },
      { remoteJid: '1203630@g.us', participant: '254700000009@s.whatsapp.net' },
    );
    expect(kindOf(event)).toBe('image');
    if (event?.kind !== 'message.received') return;
    expect(event.message.chatId).toBe('1203630@g.us');
    expect(event.message.sender).toBe('254700000009@s.whatsapp.net');
  });

  it("keeps one sent from the account's own other device", () => {
    const event = upsert({ viewOnceMessage: { message: image } }, { fromMe: true });
    expect(kindOf(event)).toBe('image');
    expect(event?.kind === 'message.received' && event.message.fromMe).toBe(true);
  });

  it('does not treat a plain picture as view once', () => {
    expect(
      kindOf(upsert({ imageMessage: { mimetype: 'image/jpeg', mediaKey: 'a2V5' } })),
    ).toBeNull();
  });
});

const suite = TEST_DB ? describe : describe.skip;

suite('saving view once files (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';
  let sessionId = '';

  const connection = (body: string): ProviderConnection =>
    ({
      downloadMedia: async () => Readable.from([Buffer.from(body)]),
    }) as unknown as ProviderConnection;

  const message = (id: string, over: Partial<InboundMessage> = {}): InboundMessage => ({
    providerMessageId: id,
    chatId: '254712345678@s.whatsapp.net',
    sender: '254712345678@s.whatsapp.net',
    senderName: 'Sam',
    timestamp: new Date(),
    type: 'view_once',
    text: null,
    viewOnce: true,
    fromMe: false,
    quotedProviderId: null,
    meta: null,
    media: null,
    viewOnceCapture: {
      kind: 'image',
      caption: 'hi',
      media: { mimetype: 'image/jpeg' } as never,
    },
    ...over,
  });

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const owner = await findUserByUsername(ctx.database.db, OWNER.username);
    workspaceId = (await listWorkspacesForUser(ctx.database.db, owner?.id ?? ''))[0]?.id ?? '';
    const [row] = await ctx.database.db
      .insert(sessions)
      .values({ workspaceId, name: 'Main' })
      .returning();
    sessionId = row?.id ?? '';
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  const session = () => ({ id: sessionId, workspaceId, name: 'Main', phone: null });

  it('saves the file with an expiry set from the settings, once per message', async () => {
    await getSettings(ctx).update(workspaceId, { retention: { viewOnceHours: 5 } });
    await captureViewOnce(ctx, session(), connection('PIXELS'), message('M1'));
    await captureViewOnce(ctx, session(), connection('PIXELS'), message('M1'));
    const list = await listViewOnce(ctx, workspaceId, {});
    expect(list).toMatchObject({ storageReady: true, capturing: true });
    expect(list.items).toHaveLength(1);
    const item = list.items[0];
    expect(item).toMatchObject({ kind: 'image', caption: 'hi', hasFile: true, size: 6 });
    const hours =
      (new Date(item?.expiresAt ?? 0).getTime() - new Date(item?.receivedAt ?? 0).getTime()) /
      3_600_000;
    expect(hours).toBeCloseTo(5, 1);
    expect([...files.values()].map(String)).toEqual(['PIXELS']);
  });

  it("saves messages from the account's own other devices and ignores ones without a file", async () => {
    await captureViewOnce(ctx, session(), connection('x'), message('M2', { fromMe: true }));
    await captureViewOnce(
      ctx,
      session(),
      connection('x'),
      message('M3', { viewOnceCapture: null }),
    );
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(2);
  });

  it('leaves a row with the reason while saving is switched off', async () => {
    await getSettings(ctx).update(workspaceId, { retention: { captureViewOnce: false } });
    await captureViewOnce(ctx, session(), connection('x'), message('M4'));
    const list = await listViewOnce(ctx, workspaceId, {});
    expect(list.items).toHaveLength(3);
    expect(list.capturing).toBe(false);
    expect(list.items.find((i) => i.failure)).toMatchObject({
      hasFile: false,
      failure: expect.stringMatching(/switched off/),
    });
    await getSettings(ctx).update(workspaceId, { retention: { captureViewOnce: true } });
  });

  it('records why a file could not be downloaded and does not crash', async () => {
    const broken = {
      downloadMedia: async () => {
        throw Object.assign(new Error('gone'), { output: { statusCode: 410 } });
      },
    } as unknown as ProviderConnection;
    await captureViewOnce(ctx, session(), broken, message('M7'));
    const list = await listViewOnce(ctx, workspaceId, {});
    expect(list.items.map((i) => i.failure).filter(Boolean)).toContainEqual(
      expect.stringMatching(/no longer had the file/),
    );
  });

  it('saves one capture when the same message is delivered twice', async () => {
    const before = (await listViewOnce(ctx, workspaceId, {})).items.length;
    await captureViewOnce(ctx, session(), connection('x'), message('M7'));
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(before);
  });

  it('removes expired captures and their files, and keeps the rest', async () => {
    await captureViewOnce(ctx, session(), connection('KEEP'), message('M5'));
    const db = ctx.database.db;
    const before = (await listViewOnce(ctx, workspaceId, {})).items.length;
    const [old] = await db
      .select()
      .from(viewOnceCaptures)
      .where(eq(viewOnceCaptures.providerMessageId, 'M1'));
    await db
      .update(viewOnceCaptures)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(viewOnceCaptures.id, old?.id ?? ''));
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(before - 1);
    expect(await removeExpiredViewOnce(ctx)).toBe(1);
    expect(files.has(old?.storageKey ?? '')).toBe(false);
    expect([...files.values()].map(String).sort()).toEqual(['KEEP', 'x', 'x']);
  });

  it('deletes one early and purges the rest', async () => {
    await captureViewOnce(ctx, session(), connection('TWO'), message('M6'));
    const items = (await listViewOnce(ctx, workspaceId, {})).items;
    const total = items.length;
    await deleteViewOnce(ctx, workspaceId, items[0]?.id ?? '');
    expect(files.size).toBe(3);
    expect(await purgeViewOnce(ctx, workspaceId)).toBe(total - 1);
    expect(files.size).toBe(0);
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(0);
  });
});

describe('view once on a linked device', () => {
  const key = { remoteJid: '254700000001@s.whatsapp.net', id: 'P1', fromMe: false };
  it('detects the empty placeholder', () => {
    const event = normalizeUpsert({ key: { ...key, isViewOnce: true }, messageTimestamp: 1 });
    expect(event).toMatchObject({ message: { type: 'view_once', viewOnceCapture: null } });
  });
  it('takes the file and caption from a reply that quotes it', () => {
    const event = normalizeUpsert({
      key,
      messageTimestamp: 1,
      message: {
        extendedTextMessage: {
          text: 'ok',
          contextInfo: {
            stanzaId: 'P0',
            quotedMessage: { imageMessage: { viewOnce: true, caption: 'secret' } },
          },
        },
      },
    });
    expect(event).toMatchObject({
      message: { quotedViewOnce: { providerMessageId: 'P0', caption: 'secret' } },
    });
  });
});
