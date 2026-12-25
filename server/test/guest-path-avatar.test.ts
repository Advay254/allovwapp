import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { normalizeGuestPath } from '../config/index.js';
import type { AppContext } from '../lib/context.js';
import { OWNER, TEST_DB, authed, login, makeContext, stop, startFresh } from './helpers.js';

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

const { buildApp } = await import('../http/app.js');

describe('guest path setting', () => {
  it('defaults to /guest and may not overlap the admin path', () => {
    expect(normalizeGuestPath(undefined, '/app')).toBe('/guest');
    expect(() => normalizeGuestPath('/app', '/app')).toThrow();
    expect(() => normalizeGuestPath('/app/guest', '/app')).toThrow();
    expect(() => normalizeGuestPath(undefined, '/guest')).toThrow();
    expect(() => normalizeGuestPath('/api', '/app')).toThrow();
  });
});

const suite = TEST_DB ? describe : describe.skip;

suite('guest pages and profile photos (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  beforeAll(async () => {
    const fresh = await startFresh();
    await fresh.app.close();
    ctx = fresh.ctx;
    ctx.config.adminPath = '/secret-console';
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(`${tmpdir()}/web-`);
    writeFileSync(`${dir}/index.html`, '<head><!--allov:head--></head><!--allov:root-->');
    app = await buildApp(ctx, { webDist: dir });
  });
  afterAll(() => stop(ctx ?? makeContext(), app));

  const page = (url: string, cookie?: string) =>
    app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

  async function guestLogin() {
    const owner = await login(app, OWNER.username, OWNER.password);
    const made = await app.inject({
      method: 'POST',
      url: '/api/v1/members/guests',
      headers: authed(owner),
      payload: { label: 'Viewer', expiry: '1h' },
    });
    const { id, code } = made.json() as { id: string; code: string };
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      payload: { code },
    });
    const c = res.cookies[0];
    expect(c?.name).toMatch(/_guest$/);
    const csrf = (res.json() as { csrfSecret: string }).csrfSecret;
    return { owner, id, cookie: `${c?.name}=${c?.value}`, csrf };
  }

  it('keeps guests off the admin path and everyone else off the guest dashboard', async () => {
    const signedOut = await page('/guest');
    expect(signedOut.statusCode).toBe(302);
    expect(signedOut.headers['location']).toBe('/guest/login');
    const codePage = await page('/guest/login');
    expect(codePage.statusCode).toBe(200);
    expect(codePage.body).not.toContain('secret-console');

    const { owner, id, cookie } = await guestLogin();
    for (const url of ['/guest', '/guest/chats', '/guest/profile', '/guest/sessions/abc']) {
      const res = await page(url, cookie);
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain('secret-console');
    }
    const asGuest = (url: string, value = cookie) =>
      app.inject({ method: 'GET', url, headers: { cookie: value, 'x-allov-view': 'guest' } });
    // The sign in page stays reachable in a browser that also holds a guest session.
    for (const url of ['/secret-console', '/secret-console/login']) {
      expect((await page(url, cookie)).statusCode).toBe(200);
    }
    // But the guest session opens nothing there, even under the member cookie's name.
    expect((await page('/api/v1/sessions', cookie)).statusCode).toBe(401);
    const renamed = cookie.replace('_guest=', '=');
    expect((await page('/api/v1/sessions', renamed)).statusCode).toBe(401);
    // Both can be signed in at once.
    const both = `${owner.cookie ?? ''}; ${cookie}`;
    expect((await page('/api/v1/members', both)).statusCode).toBe(200);
    expect((await asGuest('/api/v1/members', both)).statusCode).toBe(403);
    const own = await asGuest('/api/v1/profile');
    expect(own.statusCode).toBe(200);
    expect(own.json()).toMatchObject({ role: 'guest', photoStorage: false });
    expect((await page('/secret-console', owner.cookie ?? '')).statusCode).toBe(200);
    // A member is not a guest.
    expect((await page('/guest', owner.cookie ?? '')).statusCode).toBe(302);

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/members/guests/${id}`,
      headers: authed(owner),
    });
    expect((await page('/guest', cookie)).statusCode).toBe(302);
  });

  it('saves, serves, replaces and deletes a photo, only with storage', async () => {
    const owner = await login(app, OWNER.username, OWNER.password);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
    const put = (body: Buffer, headers = authed(owner)) =>
      app.inject({
        method: 'PUT',
        url: '/api/v1/profile/avatar',
        headers: { ...headers, 'content-type': 'image/jpeg' },
        payload: body,
      });
    const profile = async () =>
      (
        await app.inject({ method: 'GET', url: '/api/v1/profile', headers: authed(owner) })
      ).json() as { photoStorage: boolean; photoVersion: string | null };

    expect((await put(Buffer.from('<svg onload=alert(1)>'))).statusCode).toBe(400);
    expect((await put(jpeg)).statusCode).toBe(200);
    expect((await put(jpeg)).statusCode).toBe(200);
    expect(files.size).toBe(1);
    expect((await profile()).photoVersion).not.toBeNull();
    const got = await page('/api/v1/profile/avatar', owner.cookie ?? '');
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(got.rawPayload.equals(jpeg)).toBe(true);
    expect((await page('/api/v1/profile/avatar')).statusCode).toBe(401);

    const guest = await guestLogin();
    const guestHeaders = {
      cookie: guest.cookie,
      'x-allov-csrf': guest.csrf,
      'x-allov-view': 'guest',
    };
    const refused = await put(jpeg, guestHeaders);
    expect(refused.statusCode).toBe(403);

    const out = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: guestHeaders,
    });
    expect(out.statusCode).toBe(200);
    expect(out.cookies[0]?.name).toMatch(/_guest$/);

    hasBucket = false;
    expect((await profile()).photoStorage).toBe(false);
    expect((await put(jpeg)).statusCode).toBeGreaterThanOrEqual(400);
    hasBucket = true;

    const removed = await app.inject({
      method: 'DELETE',
      url: '/api/v1/profile/avatar',
      headers: authed(owner),
    });
    expect(removed.statusCode).toBe(200);
    expect(files.size).toBe(0);
    expect((await profile()).photoVersion).toBeNull();
  });
});
