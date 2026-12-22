import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { CONFIRM_HEADER } from '@allov/shared';
import type { AppContext } from '../lib/context.js';
import { OWNER, TEST_DB, authed, login, startFresh, stop, type LoginResult } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;
const ROLES = ['owner', 'admin', 'developer', 'read_only', 'guest'] as const;
type Role = (typeof ROLES)[number];

suite('permission matrix and ownership (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let owner: LoginResult;
  const who = {} as Record<Role, LoginResult>;
  const ids = {} as Record<string, string>;
  let sessionId = '';
  let workspaceId = '';

  const call = (
    role: Role,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
  ) =>
    app
      .inject({
        method,
        url: `/api/v1${url}`,
        headers: authed(who[role]),
        ...(payload ? { payload } : {}),
      })
      .then((r) => r.statusCode);

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    owner = await login(app, OWNER.username, OWNER.password);
    who.owner = owner;
    workspaceId = (await ctx.database.pool.query('select id from allov.workspaces limit 1')).rows[0]
      .id;
    sessionId = (
      await ctx.database.pool.query(
        `insert into allov.sessions (workspace_id, name) values ($1,'s') returning id`,
        [workspaceId],
      )
    ).rows[0].id;
    for (const role of ['admin', 'developer', 'read_only'] as const) {
      const made = await app.inject({
        method: 'POST',
        url: '/api/v1/members',
        headers: authed(owner),
        payload: { username: `m-${role.replace('_', '')}`, role },
      });
      const body = made.json() as {
        member: { id: string; username: string };
        temporaryPassword: string;
      };
      ids[role] = body.member.id;
      await ctx.database.pool.query(
        'update allov.member_accounts set must_change_password = false where user_id = $1',
        [body.member.id],
      );
      who[role] = await login(
        app,
        body.member.username,
        body.temporaryPassword,
        `10.1.0.${ROLES.indexOf(role)}`,
      );
      expect(who[role].status).toBe(200);
    }
    const g = await app.inject({
      method: 'POST',
      url: '/api/v1/members/guests',
      headers: authed(owner),
      payload: { label: 'g', expiry: '1h' },
    });
    const signed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/guest',
      payload: { code: (g.json() as { code: string }).code },
      remoteAddress: '10.2.0.1',
    });
    const c = signed.cookies[0];
    who.guest = {
      status: 200,
      body: {},
      headers: {},
      cookie: `${c?.name}=${c?.value}`,
      csrf: (signed.json() as { csrfSecret: string }).csrfSecret,
    };
  });
  afterAll(() => stop(ctx, app));

  // Each row: method, path, who may succeed. Everyone else must get 403.
  const ALL: Role[] = [...ROLES];
  const NOT_GUEST: Role[] = ['owner', 'admin', 'developer', 'read_only'];
  const MATRIX: [string, 'GET' | 'POST' | 'PUT' | 'DELETE', () => string, Role[], unknown?][] = [
    ['view sessions', 'GET', () => '/sessions', ALL],
    ['view safety overview', 'GET', () => '/safety/overview', ALL],
    ['view messages', 'GET', () => '/messages', ALL],
    ['list members', 'GET', () => '/members', ['owner', 'admin']],
    ['list guests', 'GET', () => '/members/guests', ['owner', 'admin']],
    [
      'invite guest',
      'POST',
      () => '/members/guests',
      ['owner', 'admin'],
      { label: 'x', expiry: '1h' },
    ],
    [
      'set warm-up',
      'PUT',
      () => `/sessions/${sessionId}/warmup`,
      ['owner', 'admin'],
      { enabled: true },
    ],
    [
      'set keep deleted',
      'PUT',
      () => `/sessions/${sessionId}/keep-deleted`,
      ['owner', 'admin'],
      { value: 'on' },
    ],
    ['count kept deleted', 'GET', () => '/messages/deleted/count', ['owner', 'admin']],
    ['read activity log', 'GET', () => `/workspaces/${workspaceId}/audit`, NOT_GUEST],
    ['list api keys', 'GET', () => '/api-keys', NOT_GUEST],
    ['list webhooks', 'GET', () => '/webhooks', NOT_GUEST],
    ['read settings', 'GET', () => '/settings', NOT_GUEST],
  ];

  it.each(MATRIX)('%s', async (_name, method, url, allowed, payload) => {
    const seen: Record<string, number> = {};
    for (const role of ROLES) seen[role] = await call(role, method, url(), payload);
    for (const role of ROLES) {
      if (allowed.includes(role)) expect(seen[role], `${role} should be allowed`).toBeLessThan(300);
      else expect(seen[role], `${role} should be refused`).toBe(403);
    }
  });

  it('settings are split by role: owner only for storage, AI and security, admin for sending rules, developer for flow secrets', async () => {
    const patch = (role: Role, body: unknown) => call(role, 'PATCH', '/settings', body);
    expect(await patch('developer', { storage: { endpoint: 'https://example.com' } })).toBe(403);
    expect(await patch('developer', { aiApiKey: 'sk-test-12345678901234567890' })).toBe(403);
    expect(await patch('developer', { security: { signInPerMinute: 100 } })).toBe(403);
    expect(await patch('developer', { messaging: { perDayCap: 5000 } })).toBe(403);
    expect(await patch('admin', { storage: { endpoint: 'https://example.com' } })).toBe(403);
    expect(await patch('admin', { security: { signInPerMinute: 100 } })).toBe(403);
    expect(await patch('admin', { mcp: { enabled: false } })).toBe(403);
    expect(await patch('read_only', { flowSecrets: { A: 'b' } })).toBe(403);
    expect(await patch('guest', { flowSecrets: { A: 'b' } })).toBe(403);
    expect(await patch('admin', { messaging: { perDayCap: 2000 } })).toBeLessThan(300);
    expect(await patch('developer', { flowSecrets: { TEST_SECRET: 'value-123' } })).toBeLessThan(
      300,
    );
    expect(await patch('owner', { security: { signInPerMinute: 20 } })).toBeLessThan(300);
  });

  it('read only members and guests cannot change anything', async () => {
    for (const role of ['read_only', 'guest'] as const) {
      expect(await call(role, 'POST', '/sessions', { name: 'x' })).toBe(403);
      expect(
        await call(role, 'POST', `/sessions/${sessionId}/messages`, {
          to: '254700000001',
          type: 'text',
          text: 'hi',
        }),
      ).toBe(403);
    }
  });

  it('hands ownership to an admin, with confirmation, and leaves exactly one owner', async () => {
    const confirm = async (targetId: string) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/confirm',
        headers: authed(owner),
        payload: { password: OWNER.password, action: 'member.transfer_ownership', targetId },
      });
      return (r.json() as { token: string }).token;
    };
    const url = (id: string) => `/api/v1/members/${id}/transfer-ownership`;
    // not without a token, not to a developer, not by an admin
    const bare = await app.inject({
      method: 'POST',
      url: url(ids['admin']!),
      headers: authed(owner),
    });
    expect((bare.json() as { error: { code: string } }).error.code).toBe('confirmation_required');
    const toDev = await app.inject({
      method: 'POST',
      url: url(ids['developer']!),
      headers: {
        ...authed(owner),
        [CONFIRM_HEADER.toLowerCase()]: await confirm(ids['developer']!),
      },
    });
    expect(toDev.statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url(ids['developer']!),
          headers: authed(who.admin),
        })
      ).statusCode,
    ).toBeGreaterThanOrEqual(400);
    const ok = await app.inject({
      method: 'POST',
      url: url(ids['admin']!),
      headers: { ...authed(owner), [CONFIRM_HEADER.toLowerCase()]: await confirm(ids['admin']!) },
    });
    expect(ok.statusCode).toBe(200);
    const roles = await ctx.database.pool.query(
      `select u.username, m.role from allov.workspace_members m join allov.users u on u.id = m.user_id where m.role in ('owner','admin') order by 1`,
    );
    expect(roles.rows).toEqual([
      { username: 'm-admin', role: 'owner' },
      { username: 'owner', role: 'admin' },
    ]);
    expect(await call('owner', 'GET', '/settings')).toBeLessThan(300);
  });
});
