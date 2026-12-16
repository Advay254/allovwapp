import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../lib/context.js';
import {
  countKept,
  keepsDeleted,
  purgeKept,
  setSessionKeepChoice,
} from '../messages/message-deleted.js';
import { TEST_DB, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('deleted message recovery (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';
  let sessionId = '';
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const pool = ctx.database.pool;
    workspaceId = (await pool.query(`select id from allov.workspaces limit 1`)).rows[0].id;
    sessionId = (
      await pool.query(
        `insert into allov.sessions (workspace_id, name) values ($1, 's') returning id`,
        [workspaceId],
      )
    ).rows[0].id;
    await pool.query(
      `insert into allov.messages (workspace_id, session_id, direction, chat_id, type, status, text, deleted_at)
       values ($1,$2,'inbound','c','text','read','kept words', now()), ($1,$2,'inbound','c','text','read',null, now()), ($1,$2,'inbound','c','text','read','live', null)`,
      [workspaceId, sessionId],
    );
  });
  afterAll(() => stop(ctx, app));

  it('keeps by default, lets a session override, counts and purges only kept content', async () => {
    expect(await keepsDeleted(ctx, workspaceId, sessionId)).toBe(true);
    await setSessionKeepChoice(ctx.database.db, sessionId, 'off');
    expect(await keepsDeleted(ctx, workspaceId, sessionId)).toBe(false);
    await setSessionKeepChoice(ctx.database.db, sessionId, 'inherit');
    expect(await countKept(ctx.database.db, workspaceId)).toBe(1);
    expect(await purgeKept(ctx, workspaceId)).toBe(1);
    expect(await countKept(ctx.database.db, workspaceId)).toBe(0);
    const live = await ctx.database.pool.query(
      `select text from allov.messages where deleted_at is null`,
    );
    expect(live.rows[0].text).toBe('live');
  });
});
