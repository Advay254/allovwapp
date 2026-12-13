import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { messages, sessions } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { authed, login, OWNER, TEST_DB, startFresh, stop, type LoginResult } from './helpers.js';

const files = new Map<string, Buffer>();
let hasBucket = true;
vi.mock('../storage/storage-s3.js', async (original) => ({
  ...(await original<typeof import('../storage/storage-s3.js')>()),
  bucketFor: async () =>
    hasBucket
      ? {
          async put(key: string, data: Buffer) {
            files.set(key, data);
          },
          async get(key: string) {
            return new Response(new Uint8Array(files.get(key) ?? []));
          },
          async remove(key: string) {
            files.delete(key);
          },
        }
      : null,
}));

const { moveDatabaseFiles, pendingUpload } = await import('../messages/message-uploads.js');

const suite = TEST_DB ? describe : describe.skip;

suite('uploaded files stay out of the database (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let owner: LoginResult;
  let workspaceId = '';
  let sessionId = '';

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const user = await findUserByUsername(ctx.database.db, OWNER.username);
    workspaceId = (await listWorkspacesForUser(ctx.database.db, user?.id ?? ''))[0]?.id ?? '';
    const [row] = await ctx.database.db
      .insert(sessions)
      .values({ workspaceId, name: 'Main', status: 'connected', linkedAt: new Date() })
      .returning();
    sessionId = row?.id ?? '';
    owner = await login(app, OWNER.username, OWNER.password);
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  const upload = (body: Buffer, to: string) =>
    app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/messages/upload?to=${to}&type=document&fileName=a.pdf`,
      headers: { ...authed(owner), 'content-type': 'application/pdf' },
      payload: body,
    });
  const rowOf = async (id: string) =>
    (await ctx.database.db.select().from(messages).where(eq(messages.id, id)))[0];

  it('puts the upload in the bucket and keeps only the key', async () => {
    const res = await upload(Buffer.from('%PDF-1.4 one'), '254700000001');
    expect(res.statusCode).toBe(202);
    const row = await rowOf(res.json<{ id: string }>().id);
    expect(row?.mediaData).toBeNull();
    expect(row?.mediaKey).toContain(`${workspaceId}/chat-media/${sessionId}/`);
    expect(files.get(row?.mediaKey ?? '')?.toString()).toBe('%PDF-1.4 one');
  });

  it('holds the file in memory and says so when there is no bucket', async () => {
    hasBucket = false;
    const res = await upload(Buffer.from('%PDF-1.4 two'), '254700000002');
    hasBucket = true;
    const row = await rowOf(res.json<{ id: string }>().id);
    expect(row?.mediaData).toBeNull();
    expect(row?.mediaKey).toBeNull();
    expect(row?.mediaNote).toContain('cannot be retried');
    expect(pendingUpload(row?.id ?? '')?.toString()).toBe('%PDF-1.4 two');
  });

  it('follows the Largest file setting without a restart', async () => {
    await getSettings(ctx).update(workspaceId, { tools: { largestFileMb: 1 } });
    const res = await upload(Buffer.alloc(1024 * 1024 + 1), '254700000003');
    expect(res.statusCode).toBe(413);
    expect(res.json<{ error: { message: string } }>().error.message).toContain('1 MB');
    const tooHigh = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: authed(owner),
      payload: { tools: { largestFileMb: 51 } },
    });
    expect(tooHigh.statusCode).toBe(400);
  });

  it('moves old database bytes to the bucket once', async () => {
    const [row] = await ctx.database.db
      .insert(messages)
      .values({
        workspaceId,
        sessionId,
        direction: 'outbound',
        chatId: '254700000004@s.whatsapp.net',
        type: 'document',
        status: 'sent',
        mediaData: Buffer.from('OLD'),
      })
      .returning({ id: messages.id });
    hasBucket = false;
    expect(await moveDatabaseFiles(ctx)).toBe(0);
    hasBucket = true;
    expect(await moveDatabaseFiles(ctx)).toBe(1);
    expect(await moveDatabaseFiles(ctx)).toBe(0);
    const moved = await rowOf(row?.id ?? '');
    expect(moved?.mediaData).toBeNull();
    expect(files.get(moved?.mediaKey ?? '')?.toString()).toBe('OLD');
  });
});
