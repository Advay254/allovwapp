import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { findUserByUsername } from '../auth/auth-users.js';
import { flows } from '../db/schema.js';
import { saveExecution } from '../flows/flow-record.js';
import { linkedRuns } from '../flows/flow-service-run.js';
import type { AppContext } from '../lib/context.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { OWNER, TEST_DB, startFresh, stop } from './helpers.js';

const suite = TEST_DB ? describe : describe.skip;

suite('error flow run links (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let workspaceId = '';

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    const user = await findUserByUsername(ctx.database.db, OWNER.username);
    workspaceId = (await listWorkspacesForUser(ctx.database.db, user?.id ?? ''))[0]?.id ?? '';
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  const save = async (name: string, runId: string, sourceRunId: string | null) => {
    const [flow] = await ctx.database.db
      .insert(flows)
      .values({ workspaceId, name, draft: { nodes: [], edges: [] }, settings: {} })
      .returning({ id: flows.id });
    const executionId = await saveExecution(ctx.database.db, {
      workspaceId,
      flowId: flow?.id ?? '',
      kind: 'failed',
      status: 'failed',
      triggerLabel: name,
      sessionId: null,
      startedAt: new Date(),
      steps: [],
      trigger: null,
      message: null,
      returns: null,
      runId,
      sourceRunId,
    });
    return { flowId: flow?.id, executionId };
  };

  it('links a failed run and its error flow run both ways', async () => {
    const source = await save('Main', 'run-a', null);
    const report = await save('Report', 'run-b', 'run-a');
    const db = ctx.database.db;
    expect(await linkedRuns(db, workspaceId, { runId: 'run-a', sourceRunId: null })).toEqual({
      sourceRun: null,
      errorRun: report,
    });
    expect(await linkedRuns(db, workspaceId, { runId: 'run-b', sourceRunId: 'run-a' })).toEqual({
      sourceRun: source,
      errorRun: null,
    });
  });
});
