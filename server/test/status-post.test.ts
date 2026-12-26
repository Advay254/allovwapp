import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { contacts, sessions } from '../db/schema.js';
import { statusSchedules } from '../db/schema-status-schedules.js';
import type { AppContext } from '../lib/context.js';
import type { ProviderConnection } from '../provider/provider-index.js';
import { setConnectionSource } from '../sessions/session-connections.js';
import { postDueStatuses } from '../statuses/status-schedule.js';
import { OWNER, TEST_DB, authed, login, makeContext, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('scheduled statuses (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
  });
  afterAll(() => stop(ctx ?? makeContext(), app));

  it('posts to saved contacts only, repeats, then stops', async () => {
    const db = ctx.database.db;
    const owner = await login(app, OWNER.username, OWNER.password);
    const made = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: authed(owner),
      payload: { name: 'Line' },
    });
    const sessionId = (made.json() as { id: string }).id;
    const [session] = await db.select().from(sessions);
    const workspaceId = session!.workspaceId;
    await db.insert(contacts).values([
      {
        sessionId,
        workspaceId,
        canonicalId: '254700000001@s.whatsapp.net',
        savedName: 'Saved',
      },
      { sessionId, workspaceId, canonicalId: '254700000002@s.whatsapp.net', pushName: 'Stranger' },
    ]);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/statuses/schedule`,
      headers: authed(owner),
      payload: { type: 'text', text: 'Hello', runAt: new Date().toISOString(), times: 2 },
    });
    expect(created.statusCode).toBe(200);

    const posted: string[][] = [];
    setConnectionSource(
      () =>
        ({
          postStatus: async (_post: unknown, audience: string[]) => {
            posted.push(audience);
          },
        }) as unknown as ProviderConnection,
    );
    const start = new Date(Date.now() + 1000);
    await postDueStatuses(ctx, start);
    await postDueStatuses(ctx, start);
    expect(posted).toEqual([['254700000001@s.whatsapp.net']]);
    await postDueStatuses(ctx, new Date(start.getTime() + 24 * 3_600_000 + 6 * 60_000));
    const [row] = await db.select().from(statusSchedules);
    expect(posted).toHaveLength(2);
    expect(row).toMatchObject({ done: 2, state: 'done', failure: null });
    setConnectionSource(() => null);
  });
});
