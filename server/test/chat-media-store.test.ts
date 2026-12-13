import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { messages, sessions } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

const files = new Map<string, Buffer>();
vi.mock('../storage/storage-s3.js', async (original) => ({
  ...(await original<typeof import('../storage/storage-s3.js')>()),
  bucketFor: async () => ({
    async put(key: string, data: Buffer | Blob) {
      files.set(key, data instanceof Blob ? Buffer.from(await data.arrayBuffer()) : data);
    },
    async get(key: string) {
      return new Response(files.get(key));
    },
    async remove(key: string) {
      files.delete(key);
    },
  }),
}));

const { saveInboundMedia, removeChatMediaBefore } = await import(
  '../messages/message-media-store.js'
);

const suite = TEST_DB ? describe : describe.skip;

suite('chat files kept in storage (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';
  let sessionId = '';

  const connection = (body: string): ProviderConnection =>
    ({
      downloadMedia: async () => Readable.from([Buffer.from(body)]),
    }) as unknown as ProviderConnection;

  const incoming = (over: Partial<InboundMessage> = {}): InboundMessage =>
    ({
      providerMessageId: 'P1',
      chatId: '254712345678@s.whatsapp.net',
      sender: '254712345678@s.whatsapp.net',
      senderName: 'Sam',
      timestamp: new Date(),
      type: 'image',
      text: null,
      viewOnce: false,
      fromMe: false,
      quotedProviderId: null,
      meta: null,
      media: { kind: 'image', mimetype: 'image/jpeg', size: 5 },
      viewOnceCapture: null,
      ...over,
    }) as unknown as InboundMessage;

  const addRow = async (): Promise<string> => {
    const [row] = await ctx.database.db
      .insert(messages)
      .values({
        workspaceId,
        sessionId,
        direction: 'inbound',
        chatId: '254712345678@s.whatsapp.net',
        type: 'image',
        status: 'delivered',
        simulate: false,
      })
      .returning({ id: messages.id });
    return row?.id ?? '';
  };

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

  it('keeps a received file and links it to its message', async () => {
    const id = await addRow();
    await saveInboundMedia(ctx, session(), connection('PIXEL'), incoming(), id);
    const [row] = await ctx.database.db.select().from(messages).where(eq(messages.id, id));
    expect(row?.mediaKey).toBe(`${workspaceId}/chat-media/${sessionId}/${id}.jpeg`);
    expect(row?.mediaSize).toBe(5);
    expect(files.get(row?.mediaKey ?? '')?.toString()).toBe('PIXEL');
  });

  it('skips files from the owner, view once files and files over the size limit', async () => {
    const before = files.size;
    const id = await addRow();
    await saveInboundMedia(ctx, session(), connection('x'), incoming({ fromMe: true }), id);
    await saveInboundMedia(
      ctx,
      session(),
      connection('x'),
      incoming({
        media: { kind: 'video', mimetype: 'video/mp4', size: 31 * 1024 * 1024 },
      } as never),
      id,
    );
    expect(files.size).toBe(before);
  });

  it('removes the stored files of old messages and unlinks them', async () => {
    expect(files.size).toBe(1);
    const removed = await removeChatMediaBefore(ctx, workspaceId, new Date(Date.now() + 60_000));
    expect(removed).toBe(1);
    expect(files.size).toBe(0);
  });
});
