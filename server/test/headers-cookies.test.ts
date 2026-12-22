import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../lib/context.js';
import { buildApp } from '../http/app.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('headers, cookies and cross-origin rules (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let secure: FastifyInstance;
  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    secure = await buildApp(
      { ...ctx, config: { ...ctx.config, secureCookies: true } },
      { webDist: null },
    );
  });
  afterAll(async () => {
    await secure.close();
    await stop(ctx, app);
  });

  it('sends the protective headers on the API', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['content-security-policy']).not.toContain('unsafe-inline');
    expect(r.headers['content-security-policy']).not.toContain('unsafe-eval');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('never allows another website to call the API from a browser', async () => {
    const plain = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { origin: 'https://evil.example' },
    });
    expect(plain.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/sessions',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(preflight.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('sets the session cookie as HttpOnly, SameSite and, behind HTTPS, Secure', async () => {
    for (const [server, expectSecure] of [
      [app, false],
      [secure, true],
    ] as const) {
      const r = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: expectSecure ? '10.30.0.2' : '10.30.0.1',
        payload: OWNER,
      });
      expect(r.statusCode).toBe(200);
      const cookie = String(r.headers['set-cookie']);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\//);
      expect(/Secure/i.test(cookie)).toBe(expectSecure);
      if (expectSecure) expect(cookie.startsWith('__Host-')).toBe(true);
    }
  });

  it('sends the strict transport header only behind HTTPS', async () => {
    const plain = await app.inject({ method: 'GET', url: '/health' });
    const https = await secure.inject({ method: 'GET', url: '/health' });
    expect(plain.headers['strict-transport-security']).toBeUndefined();
    expect(https.headers['strict-transport-security']).toContain('max-age=');
  });

  it('refuses a state-changing request without the anti forgery header', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '10.30.0.3',
      payload: OWNER,
    });
    const c = login.cookies[0];
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/members/guests',
      headers: { cookie: `${c?.name}=${c?.value}` },
      payload: { label: 'x', expiry: '1h' },
    });
    expect(r.statusCode).toBe(403);
    expect((r.json() as { error: { code: string } }).error.code).toBe('csrf_failed');
  });
});
