import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { chats, messages, sessions } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { readChat } from '../messages/message-actions.js';
import { setConnectionSource } from '../sessions/session-connections.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('marking a chat as read (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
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
    setConnectionSource(() => ({ markRead: async () => undefined }) as never);
  });
  afterAll(async () => {
    setConnectionSource(() => null);
    await stop(ctx, app);
  });

  it.each([0, 1, 3])('marks %i unread messages and clears the badge', async (count) => {
    const chatId = `25470000000${count}@s.whatsapp.net`;
    const db = ctx.database.db;
    await db
      .insert(chats)
      .values({ workspaceId, sessionId, chatId, lastAt: new Date(), unread: count });
    for (let i = 0; i < count; i += 1) {
      await db.insert(messages).values({
        workspaceId,
        sessionId,
        chatId,
        direction: 'inbound',
        type: 'text',
        status: 'delivered',
        providerMessageId: `read-${count}-${i}`,
      });
    }
    expect(await readChat(ctx, workspaceId, sessionId, chatId)).toEqual({ marked: count });
    const rows = await db.select().from(messages).where(eq(messages.chatId, chatId));
    expect(rows.filter((row) => row.status === 'read' && row.readAt)).toHaveLength(count);
    const [chat] = await db.select().from(chats).where(eq(chats.chatId, chatId));
    expect(chat?.unread).toBe(0);
  });
});
