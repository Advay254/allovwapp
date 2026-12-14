import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { mergeKnownDuplicates } from '../chats/chat-merge.js';
import { listChats, upsertContacts } from '../chats/chat-store.js';
import { chats, messages, sessions } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('one person, one chat (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';
  let sessionId = '';
  const lid = '99887766554433@lid';
  const phone = '254712345678@s.whatsapp.net';

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const user = await findUserByUsername(ctx.database.db, OWNER.username);
    workspaceId = (await listWorkspacesForUser(ctx.database.db, user?.id ?? ''))[0]?.id ?? '';
    const [row] = await ctx.database.db
      .insert(sessions)
      .values({ workspaceId, name: 'Main', status: 'connected', linkedAt: new Date() })
      .returning();
    sessionId = row?.id ?? '';
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  const list = () =>
    listChats(ctx.database.db, workspaceId, { sessionId, limit: 10 }).then((page) => page.items);

  it('merges both addresses when the pair is learned, and only once', async () => {
    const db = ctx.database.db;
    for (const [i, chatId] of [lid, phone].entries()) {
      await db
        .insert(chats)
        .values({ workspaceId, sessionId, chatId, lastAt: new Date(), unread: 1, messageCount: 1 });
      await db.insert(messages).values({
        workspaceId,
        sessionId,
        chatId,
        direction: 'inbound',
        type: 'text',
        status: 'delivered',
        providerMessageId: `merge-${i}`,
      });
    }
    expect((await list()).map((c) => c.numberLine).sort()).toEqual([
      '+254712345678',
      'Number hidden by WhatsApp',
    ]);
    await upsertContacts(db, workspaceId, sessionId, [
      { jid: lid, lid, phoneJid: phone, pushName: 'Sam' },
    ]);
    const merged = await list();
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      chatId: phone,
      title: 'Sam',
      numberLine: '+254712345678',
      unread: 2,
      messageCount: 2,
    });
    const rows = await db.select().from(messages).where(eq(messages.chatId, phone));
    expect(rows).toHaveLength(2);
    expect(await mergeKnownDuplicates(ctx)).toBe(0);
  });
});
