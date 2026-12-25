import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { maskForGuest, guestMayCall, MASK } from '../members/guest-mask.js';
import type { AppContext } from '../lib/context.js';
import { OWNER, TEST_DB, authed, login, startFresh, stop } from './helpers.js';

describe('guest masking', () => {
  it('hides sensitive strings and flags the object', () => {
    const out = maskForGuest({
      name: 'Shop',
      phoneNumber: '254700000001',
      count: 3,
      items: [{ text: 'hi' }],
    });
    expect(out).toEqual({
      name: 'Shop',
      phoneNumber: MASK,
      count: 3,
      items: [{ text: MASK, masked: true }],
      masked: true,
    });
  });
  it('lets guests read but never reach credentials, files or streams', () => {
    expect(guestMayCall('GET', '/api/v1/sessions')).toBe(true);
    for (const path of [
      '/api/v1/members',
      '/api/v1/keys',
      '/api/v1/settings',
      '/api/v1/events',
      '/api/v1/media/1/download',
    ]) {
      expect(guestMayCall('GET', path)).toBe(false);
    }
    expect(guestMayCall('POST', '/api/v1/sessions')).toBe(false);
  });
});

const suite = TEST_DB ? describe : describe.skip;

suite('guest sign in (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
  });
  afterAll(() => stop(ctx, app));

  it('invites, signs in read-only, is blocked from credentials, and is revoked at once', async () => {
    const owner = await login(app, OWNER.username, OWNER.password);
    const made = await app.inject({
      method: 'POST',
      url: '/api/v1/members/guests',
      headers: authed(owner),
      payload: { label: 'Auditor', expiry: '1h' },
    });
    expect(made.statusCode).toBe(200);
    const { id, code } = made.json() as { id: string; code: string };
    const stored = await ctx.database.pool.query('select code_hash from allov.guest_invites');
    expect(JSON.stringify(stored.rows)).not.toContain(code);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      payload: { code: 'x'.repeat(43) },
      remoteAddress: '10.9.9.9',
    });
    expect(bad.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      payload: { code },
      remoteAddress: '10.0.0.7',
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { csrfSecret: string; expiresAt: string };
    expect(new Date(body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);
    const cookie = ok.cookies[0];
    const guest = {
      cookie: `${cookie?.name}=${cookie?.value}`,
      'x-allov-csrf': body.csrfSecret,
      'x-allov-view': 'guest',
    };

    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/members', headers: guest })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/api-keys', headers: guest })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/members/guests',
          headers: guest,
          payload: { label: 'x', expiry: '1h' },
        })
      ).statusCode,
    ).toBe(403);
    const members = await app.inject({
      method: 'GET',
      url: '/api/v1/members',
      headers: authed(owner),
    });
    expect(JSON.stringify(members.json())).not.toContain('guest-');

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/members/guests',
      headers: authed(owner),
    });
    expect((list.json() as { items: { status: string }[] }).items[0]?.status).toBe('active');
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/members/guests/${id}`,
          headers: authed(owner),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/auth/session', headers: guest })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/guest',
          payload: { code },
          remoteAddress: '10.0.0.8',
        })
      ).statusCode,
    ).toBe(401);
  });

  it('locks out repeated wrong codes', async () => {
    let last = 0;
    for (let i = 0; i < 7; i++) {
      last = (
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/guest',
          payload: { code: 'y'.repeat(43) },
          remoteAddress: '10.5.5.5',
        })
      ).statusCode;
    }
    expect(last).toBe(429);
  });
});
