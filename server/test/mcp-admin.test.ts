import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FLOW_NODE_TYPES, flowNodeSchema, MEDIA_LINK_SECONDS } from '@allov/shared';
import { schema, syncSchema } from '../db/schema-sync.js';
import { saveExecution } from '../flows/flow-record.js';
import { buildApp } from '../http/app.js';
import type { AppContext } from '../lib/context.js';
import { createLogger } from '../lib/log.js';
import { mediaLink, scrubMediaLinks, validMediaLink, withMediaUrl } from '../media/media-link.js';
import { authed, login, OWNER, startFresh, stop, TEST_DB, testConfig } from './helpers.js';

describe('media link signatures', () => {
  const config = testConfig();
  const id = '11111111-1111-4111-8111-111111111111';
  const parts = (url: string) => new URL(url).searchParams;

  it('accepts a fresh link and refuses expired or altered ones', () => {
    const now = Date.now();
    const q = parts(mediaLink(config, id, now).url);
    const exp = q.get('exp') as string;
    const sig = q.get('sig') as string;
    expect(validMediaLink(config, id, exp, sig, now)).toBe(true);
    expect(validMediaLink(config, id, exp, sig, now + (MEDIA_LINK_SECONDS + 1) * 1000)).toBe(false);
    expect(validMediaLink(config, id, String(Number(exp) + 60), sig, now)).toBe(false);
    expect(validMediaLink(config, id.replace('1', '2'), exp, sig, now)).toBe(false);
    expect(validMediaLink(config, id, exp, `${sig.slice(0, -2)}zz`, now)).toBe(false);
    expect(validMediaLink(config, id, exp, undefined, now)).toBe(false);
  });

  it('adds mediaUrl only to messages with a file, and scrubs it', () => {
    const base = { type: 'trigger.message', label: '', sessionId: null, chatId: null };
    const trigger = { ...base, messageRef: null, data: { messageId: id, media: { size: 1 } } };
    const url = String(withMediaUrl(config, trigger).data['mediaUrl']);
    expect(url).toContain(`/files/messages/${id}?exp=`);
    expect(trigger.data).not.toHaveProperty('mediaUrl');
    expect(
      withMediaUrl(config, { ...trigger, data: { messageId: id, media: null } }).data['mediaUrl'],
    ).toBe('');
    const stored = JSON.stringify(
      scrubMediaLinks({ a: [url], b: `see ${encodeURIComponent(url)}` }),
    );
    expect(stored).not.toContain(parts(url).get('sig'));
  });

  it('describes every node type', () => {
    const all = flowNodeSchema().nodes;
    expect(all.map((n) => n.type)).toEqual([...FLOW_NODE_TYPES]);
    for (const node of all) {
      for (const field of Object.keys(node.defaults)) expect(node.fields).toHaveProperty(field);
    }
    expect(flowNodeSchema('logic.filter').nodes[0]?.fields).toHaveProperty('root');
  });
});

describe.skipIf(!TEST_DB)('keys, links and tools over REST and MCP', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let session: Awaited<ReturnType<typeof login>>;
  let manager: { id: string; secret: string };
  const logs: string[] = [];
  const secrets: string[] = [];

  const person = async (name: string, scopes: string[], expiresInDays?: number) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: authed(session),
      payload: { name, scopes, ...(expiresInDays ? { expiresInDays } : {}) },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { key: { id: string }; secret: string };
    secrets.push(body.secret);
    return { id: body.key.id, secret: body.secret };
  };

  const rest = (key: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${key}` },
      ...(payload ? { payload } : {}),
    });

  const rpc = async (key: string, method: string, params: object) => {
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    return res.json() as {
      result: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean };
    };
  };
  const tool = async (key: string, name: string, args: object = {}) => {
    const { result } = await rpc(key, 'tools/call', { name, arguments: args });
    return {
      error: result.isError === true,
      body: JSON.parse(result.content?.[0]?.text ?? '{}') as Record<string, never>,
    };
  };

  beforeAll(async () => {
    const started = await startFresh();
    ctx = started.ctx;
    await started.app.close();
    ctx.logger = createLogger('debug', { write: (line: string) => void logs.push(line) });
    app = await buildApp(ctx, { webDist: null });
    session = await login(app, OWNER.username, OWNER.password);
    manager = await person('manager', ['keys:manage', 'messages:read', 'flows:write']);
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  it('hides key tools and routes from a key without keys:manage', async () => {
    const plain = await person('plain', ['messages:read']);
    const names = (await rpc(plain.secret, 'tools/list', {})).result.tools?.map((t) => t.name);
    expect(names).toContain('messages_media_link');
    const listed = (await rpc(manager.secret, 'tools/list', {})).result.tools as unknown as {
      name: string;
      annotations: { readOnlyHint: boolean; destructiveHint: boolean };
    }[];
    const hints = (n: string) => listed.find((t) => t.name === n)?.annotations;
    expect(hints('api_keys_list')).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(hints('api_keys_revoke')).toEqual({ readOnlyHint: false, destructiveHint: true });
    expect(names?.filter((n) => n.startsWith('api_keys_'))).toEqual([]);
    expect((await rest(plain.secret, 'GET', '/api-keys')).statusCode).toBe(403);
    const create = { name: 'x', scopes: ['messages:read'] };
    expect((await rest(plain.secret, 'POST', '/api-keys', create)).statusCode).toBe(403);
  });

  it('refuses scope escalation and gives new keys an expiry', async () => {
    for (const scopes of [
      ['messages:send'],
      ['keys:manage'],
      ['messages:read', 'webhooks:manage'],
    ]) {
      const res = await rest(manager.secret, 'POST', '/api-keys', { name: 'no', scopes });
      expect(res.statusCode).toBe(403);
    }
    const made = await tool(manager.secret, 'api_keys_create', {
      name: 'child',
      scopes: ['messages:read', 'flows:read'],
    });
    expect(made.error).toBe(false);
    const { key, secret } = made.body as unknown as {
      key: { expiresAt: string };
      secret: string;
    };
    secrets.push(secret);
    const days = (Date.parse(key.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(90);
    expect((await rest(secret, 'GET', '/messages')).statusCode).toBe(200);
    const listed = await tool(manager.secret, 'api_keys_list');
    expect(JSON.stringify(listed.body)).not.toContain(secret);
  });

  it('never lets a child outlive its parent, and expired keys stop working', async () => {
    const short = await person('short', ['keys:manage', 'messages:read'], 5);
    const res = await rest(short.secret, 'POST', '/api-keys', {
      name: 'c',
      scopes: ['messages:read'],
    });
    const child = res.json() as { key: { id: string; expiresAt: string }; secret: string };
    secrets.push(child.secret);
    expect(Date.parse(child.key.expiresAt)).toBeLessThan(Date.now() + 6 * 86_400_000);
    await ctx.database.pool.query(
      `update allov.api_keys set expires_at = now() - interval '1 minute' where id = $1`,
      [child.key.id],
    );
    expect((await rest(child.secret, 'GET', '/messages')).statusCode).toBe(401);
  });

  it('lets a key revoke only its own keys, with confirmation', async () => {
    const other = await person('other', ['messages:read']);
    const foreign = await tool(manager.secret, 'api_keys_revoke', {
      keyId: other.id,
      confirm: other.id,
    });
    expect(foreign.error).toBe(true);
    const made = await rest(manager.secret, 'POST', '/api-keys', {
      name: 'mine',
      scopes: ['messages:read'],
    });
    const mine = made.json() as { key: { id: string }; secret: string };
    secrets.push(mine.secret);
    const wrong = await tool(manager.secret, 'api_keys_revoke', {
      keyId: mine.key.id,
      confirm: other.id,
    });
    expect(wrong.error).toBe(true);
    const done = await tool(manager.secret, 'api_keys_revoke', {
      keyId: mine.key.id,
      confirm: mine.key.id,
    });
    expect(done.error).toBe(false);
    expect((await rest(mine.secret, 'GET', '/messages')).statusCode).toBe(401);
    expect((await rest(other.secret, 'GET', '/messages')).statusCode).toBe(200);
    const audit = await ctx.database.pool.query(
      `select action from allov.audit_logs where target_id = $1 order by created_at`,
      [mine.key.id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['api_key.created', 'api_key.revoked']);
  });

  it('serves one file through a signed link with no login', async () => {
    const ws = await ctx.database.pool.query('select id from allov.workspaces limit 1');
    const s = await ctx.database.pool.query(
      `insert into allov.sessions (workspace_id, name) values ($1, 's') returning id`,
      [ws.rows[0].id],
    );
    const m = await ctx.database.pool.query(
      `insert into allov.messages (workspace_id, session_id, direction, chat_id, type, status,
         media_data, media_mimetype, media_filename)
       values ($1, $2, 'inbound', '254700000000@s.whatsapp.net', 'document', 'read',
         $3, 'application/zip', 'a.zip') returning id`,
      [ws.rows[0].id, s.rows[0].id, Buffer.from('zip-bytes')],
    );
    const link = await tool(manager.secret, 'messages_media_link', { messageId: m.rows[0].id });
    expect(link.error).toBe(false);
    const url = new URL(String(link.body['url']));
    const got = await app.inject({ method: 'GET', url: url.pathname + url.search });
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe('zip-bytes');
    expect(got.headers['content-disposition']).toContain('attachment; filename="a.zip"');
    secrets.push(url.searchParams.get('sig') as string);
    url.searchParams.set('exp', String(Number(url.searchParams.get('exp')) + 1));
    const bad = await app.inject({ method: 'GET', url: url.pathname + url.search });
    expect(bad.statusCode).toBe(404);
  });

  it('manages webhooks and deletes only archived, confirmed flows', async () => {
    const admin = await person('admin', ['webhooks:manage', 'flows:write']);
    const hook = await tool(admin.secret, 'webhooks_create', {
      url: 'https://93.184.216.34/hook',
      events: ['message.received'],
    });
    expect(hook.error).toBe(false);
    expect(hook.body).not.toHaveProperty('secret');
    const id = (hook.body as unknown as { endpoint: { id: string } }).endpoint.id;
    expect(
      (await tool(admin.secret, 'webhooks_update', { webhookId: id, active: false })).error,
    ).toBe(false);
    expect((await rest(admin.secret, 'DELETE', `/webhooks/${id}`)).statusCode).not.toBe(200);
    const gone = await tool(admin.secret, 'webhooks_delete', { webhookId: id, confirm: id });
    expect(gone.error).toBe(false);

    const flow = await tool(admin.secret, 'flows_create', { name: 'f' });
    const flowId = String(flow.body['id']);
    const args = { flowId, confirm: flowId };
    expect((await tool(admin.secret, 'flows_delete', args)).error).toBe(true);
    const exported = await tool(admin.secret, 'flows_export', { flowId });
    expect((await tool(admin.secret, 'flows_import', exported.body)).error).toBe(false);
    await tool(admin.secret, 'flows_archive', { flowId });
    expect((await tool(admin.secret, 'flows_delete', args)).error).toBe(false);
    expect((await tool(admin.secret, 'flows_node_schema', { type: 'logic.filter' })).error).toBe(
      false,
    );
  });

  it('keeps media links out of saved runs', async () => {
    const ws = (await ctx.database.pool.query('select id from allov.workspaces limit 1')).rows[0]
      .id as string;
    const flow = await ctx.database.pool.query(
      `insert into allov.flows (workspace_id, name, draft) values ($1, 'log', '{}') returning id`,
      [ws],
    );
    const link = mediaLink(ctx.config, '11111111-1111-4111-8111-111111111111').url;
    const id = await saveExecution(ctx.database.db, {
      workspaceId: ws,
      flowId: flow.rows[0].id,
      kind: 'success',
      status: 'succeeded',
      triggerLabel: 't',
      sessionId: null,
      startedAt: new Date(),
      steps: [],
      trigger: { mediaUrl: link },
      message: link,
      returns: { link },
    });
    const saved = await ctx.database.pool.query(
      'select detail, error_message from allov.flow_executions where id = $1',
      [id],
    );
    expect(JSON.stringify(saved.rows[0])).not.toContain(new URL(link).searchParams.get('sig'));
  });

  it('never writes a secret to the log', () => {
    const out = logs.join('\n');
    expect(out.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(out).not.toContain(secret);
  });

  it('grants keys:manage to exactly one MCP GATEWAY key, and is safe to run twice', async () => {
    const step = schema.steps.find((s) => s.id.endsWith('grant-mcp-gateway-keys-manage'));
    const sql = step?.sql as string;
    const scopesOf = async (keyId: string) =>
      (await ctx.database.pool.query('select scopes from allov.api_keys where id = $1', [keyId]))
        .rows[0].scopes as string[];
    const first = await person('MCP GATEWAY', ['messages:read']);
    const second = await person('MCP GATEWAY', ['messages:read']);
    await ctx.database.pool.query(sql);
    expect(await scopesOf(first.id)).toEqual(['messages:read']);
    expect(await scopesOf(second.id)).toEqual(['messages:read']);
    await ctx.database.pool.query('update allov.api_keys set revoked_at = now() where id = $1', [
      second.id,
    ]);
    await ctx.database.pool.query(sql);
    await ctx.database.pool.query(sql);
    expect(await scopesOf(first.id)).toEqual(['messages:read', 'keys:manage']);
    expect(await scopesOf(second.id)).toEqual(['messages:read']);
    expect((await syncSchema(ctx.database.pool)).applied).toEqual([]);
  });
});
