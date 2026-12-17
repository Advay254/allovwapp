import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SETTINGS_DEFAULTS } from '@allov/shared';
import type { AppContext } from '../lib/context.js';
import { removeChatMediaBefore } from '../messages/message-media-store.js';
import { pacingFor, syncPacingState } from '../messages/send-pacing.js';
import { TEST_DB, startFresh, stop } from './helpers.js';

const rules = SETTINGS_DEFAULTS.messaging;
const calm = { minute: 0, hour: 0, day: 0, recentSent: 0, recentFailed: 0 };

describe('pause and defaults', () => {
  it('pauses only past the sample size and the failure share', () => {
    expect(pacingFor(rules, { ...calm, recentSent: 2, recentFailed: 8 }, null).paused).toBe(true);
    expect(pacingFor(rules, { ...calm, recentSent: 1, recentFailed: 4 }, null).paused).toBe(false);
    expect(
      pacingFor({ ...rules, autoPauseEnabled: false }, { ...calm, recentFailed: 50 }, null).paused,
    ).toBe(false);
  });
  it('turns warm-up on for new numbers and keeps deleted messages by default', () => {
    expect(rules.warmupNewSessions).toBe(true);
    expect(rules.keepDeleted).toBe(true);
  });
});

const suite = TEST_DB ? describe : describe.skip;

suite('safety events and retention (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';
  let sessionId = '';
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const pool = ctx.database.pool;
    workspaceId = (await pool.query('select id from allov.workspaces limit 1')).rows[0].id;
    sessionId = (
      await pool.query(
        `insert into allov.sessions (workspace_id, name) values ($1,'s') returning id`,
        [workspaceId],
      )
    ).rows[0].id;
  });
  afterAll(() => stop(ctx, app));

  it('sends slowed_down and paused events once per change, and again when they end', async () => {
    const db = ctx.database.db;
    const bad = pacingFor(rules, { ...calm, recentSent: 2, recentFailed: 8 }, null);
    expect((await syncPacingState(db, workspaceId, sessionId, bad, 60)).sort()).toEqual([
      'session.paused:on',
      'session.slowed_down:on',
    ]);
    expect(await syncPacingState(db, workspaceId, sessionId, bad, 60)).toEqual([]);
    const ok = pacingFor(rules, calm, null);
    expect((await syncPacingState(db, workspaceId, sessionId, ok, 60)).sort()).toEqual([
      'session.paused:off',
      'session.slowed_down:off',
    ]);
  });

  it('removes the file of a kept deleted message with the normal retention, and keeps the marker', async () => {
    const pool = ctx.database.pool;
    await pool.query(
      `insert into allov.messages (workspace_id, session_id, direction, chat_id, type, status, text, media_key, deleted_at, created_at)
       values ($1,$2,'inbound','c','image','read','caption','files/x.jpg', now(), now() - interval '10 days')`,
      [workspaceId, sessionId],
    );
    expect(await removeChatMediaBefore(ctx, workspaceId, new Date(Date.now() - 86_400_000))).toBe(
      1,
    );
    const row = (
      await pool.query(`select media_key, deleted_at from allov.messages where text = 'caption'`)
    ).rows[0];
    expect(row.media_key).toBeNull();
    expect(row.deleted_at).not.toBeNull();
  });
});
