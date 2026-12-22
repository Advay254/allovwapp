import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { validateGraph, type FlowGraph } from '@allov/shared';
import { findUserByUsername } from '../auth/auth-users.js';
import { sessions } from '../db/schema.js';
import { startFlows } from '../flows/flow-index.js';
import { testFlow } from '../flows/flow-service-run.js';
import type { AppContext } from '../lib/context.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { authed, login, OWNER, TEST_DB, startFresh, stop, type LoginResult } from './helpers.js';

// Look-up tools read public services even in a dry run. No test calls a real one.
vi.mock('../lib/net-guard.js', async (original) => ({
  ...(await original<typeof import('../lib/net-guard.js')>()),
  guardedRequest: async () => ({
    status: 200,
    headers: {},
    body: Buffer.from('{}'),
    url: 'https://example.com',
  }),
}));

interface Template {
  id: string;
  graph: FlowGraph;
}

// The templates live in the dashboard. The path is built so the server build does not include them.
const source = new URL(['..', '..', 'web', 'flows', 'flow-templates.ts'].join('/'), import.meta.url)
  .href;
const { FLOW_TEMPLATES } = (await import(source)) as { FLOW_TEMPLATES: Template[] };

const suite = TEST_DB ? describe : describe.skip;

suite('every flow template passes a dry run (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let owner: LoginResult;
  let workspaceId = '';
  let sessionId = '';
  let flows: ReturnType<typeof startFlows> | null = null;

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    flows = startFlows(ctx);
    const user = await findUserByUsername(ctx.database.db, OWNER.username);
    workspaceId = (await listWorkspacesForUser(ctx.database.db, user?.id ?? ''))[0]?.id ?? '';
    const [row] = await ctx.database.db
      .insert(sessions)
      .values({ workspaceId, name: 'Main', status: 'connected', linkedAt: new Date() })
      .returning();
    sessionId = row?.id ?? '';
    owner = await login(app, OWNER.username, OWNER.password);
    const settings = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: authed(owner),
      payload: { tools: { videoEffects: true } },
    });
    expect(settings.statusCode).toBe(200);
  });
  afterAll(async () => {
    flows?.stop();
    await stop(ctx, app);
  });

  it.each(FLOW_TEMPLATES.map((template) => [template.id, template] as const))(
    '%s',
    async (_id, template) => {
      const errors = validateGraph(template.graph, { maxNodes: 60, callableFlowIds: null }).filter(
        (issue) => issue.level === 'error',
      );
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/flows',
        headers: authed(owner),
        payload: { name: template.id, graph: template.graph },
      });
      expect(created.statusCode).toBe(201);
      const trigger = template.graph.nodes.find((node) => node.type === 'trigger.message');
      const value = String(trigger?.config['value'] ?? 'hello');
      const result = await testFlow(ctx, workspaceId, created.json<{ id: string }>().id, {
        mode: 'dry',
        sessionId,
        sample: {
          text: `${value} https://example.com`,
          chatId:
            trigger?.config['chatType'] === 'group'
              ? '120363000000000001@g.us'
              : '254700000001@s.whatsapp.net',
        },
      } as never);
      // A template may need something only its owner knows (a number, a secret). Say which.
      expect({
        errors: errors.map((e) => e.message),
        result: result.status === 'failed' ? result.message : null,
      }).toEqual({
        errors: [],
        result: null,
      });
      expect(result.status).not.toBe('failed');
    },
  );
});
