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
    async put(key: string, data: Buffer) {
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

  it('skips messages from the owner and ones without a file', async () => {
    await captureViewOnce(ctx, session(), connection('x'), message('M2', { fromMe: true }));
    await captureViewOnce(
      ctx,
      session(),
      connection('x'),
      message('M3', { viewOnceCapture: null }),
    );
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(1);
  });

  it('saves nothing while the switch is off', async () => {
    await getSettings(ctx).update(workspaceId, { retention: { captureViewOnce: false } });
    await captureViewOnce(ctx, session(), connection('x'), message('M4'));
    const list = await listViewOnce(ctx, workspaceId, {});
    expect(list.items).toHaveLength(1);
    expect(list.capturing).toBe(false);
    await getSettings(ctx).update(workspaceId, { retention: { captureViewOnce: true } });
  });

  it('removes expired captures and their files, and keeps the rest', async () => {
    await captureViewOnce(ctx, session(), connection('KEEP'), message('M5'));
    const db = ctx.database.db;
    const [old] = await db
      .select()
      .from(viewOnceCaptures)
      .where(eq(viewOnceCaptures.providerMessageId, 'M1'));
    await db
      .update(viewOnceCaptures)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(viewOnceCaptures.id, old?.id ?? ''));
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(1);
    expect(await removeExpiredViewOnce(ctx)).toBe(1);
    expect(files.has(old?.storageKey ?? '')).toBe(false);
    expect([...files.values()].map(String)).toEqual(['KEEP']);
  });

  it('deletes one early and purges the rest', async () => {
    await captureViewOnce(ctx, session(), connection('TWO'), message('M6'));
    const items = (await listViewOnce(ctx, workspaceId, {})).items;
    expect(items).toHaveLength(2);
    await deleteViewOnce(ctx, workspaceId, items[0]?.id ?? '');
    expect(files.size).toBe(1);
    expect(await purgeViewOnce(ctx, workspaceId)).toBe(1);
    expect(files.size).toBe(0);
    expect((await listViewOnce(ctx, workspaceId, {})).items).toHaveLength(0);
  });
});
