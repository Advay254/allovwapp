import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../lib/context.js';
import { OWNER, TEST_DB, authed, login, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('rate limits (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
  });
  afterAll(() => stop(ctx, app));

  it('answers 429 with how long to wait, after too many sign in tries from one address', async () => {
    let last = { statusCode: 0, headers: {} as Record<string, unknown>, body: '' };
    for (let i = 0; i < 15; i++) {
      last = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: '10.20.0.1',
        payload: { username: 'nobody', password: 'wrong-password-123' },
      });
    }
    expect(last.statusCode).toBe(429);
    expect(String(last.headers['retry-after'])).toMatch(/^\d+$/);
    expect(last.body).toMatch(/try again in \d+ seconds|Try again/i);
  });

  it('limits heavy actions on their own, lower than normal requests', async () => {
    const owner = await login(app, OWNER.username, OWNER.password, '10.20.0.2');
    let limited = 0;
    for (let i = 0; i < 30; i++) {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/storage/test',
        headers: authed(owner),
        remoteAddress: '10.20.0.2',
      });
      if (r.statusCode === 429) limited += 1;
    }
    expect(limited).toBeGreaterThan(5);
    const normal = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions',
      headers: authed(owner),
      remoteAddress: '10.20.0.2',
    });
    expect(normal.statusCode).toBe(200);
  });

  it('counts wrong API keys against the address', async () => {
    let last = 0;
    for (let i = 0; i < 80; i++) {
      last = (
        await app.inject({
          method: 'GET',
          url: '/api/v1/sessions',
          headers: { authorization: 'Bearer allov_notarealkey_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' },
          remoteAddress: '10.20.0.3',
        })
      ).statusCode;
    }
    expect(last).toBe(429);
  });

  it('limits one address on a flow webhook even when the token is wrong', async () => {
    let last = 0;
    for (let i = 0; i < 700; i++) {
      last = (
        await app.inject({
          method: 'POST',
          url: '/hooks/flows/00000000-0000-4000-8000-000000000000/wrong-token',
          remoteAddress: '10.20.0.4',
          payload: {},
        })
      ).statusCode;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});
