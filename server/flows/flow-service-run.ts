import { and, eq, inArray, sql } from 'drizzle-orm';
import { messageTrigger } from './flow-triggers.js';
import { validateGraph, type FlowTestBody } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowExecutions } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { flowEngineOf } from './flow-index.js';
import type { LiveFlow } from './flow-live.js';
import { compile } from './flow-runner.js';
import { asGraph, getFlowRow, triggerTypeOf } from './flow-store.js';
import type { FlowSettingsRecord, TriggerData } from './flow-types.js';

function sampleTrigger(
  type: string,
  body: FlowTestBody,
  flowSessionId: string | null,
): TriggerData {
  const sessionId = body.sessionId ?? flowSessionId;
  const s = body.sample ?? {};
  const str = (k: string, d = ''): string => (typeof s[k] === 'string' ? (s[k] as string) : d);
  if (type === 'trigger.message') {
    const chatId = str('chatId', '254700000000@s.whatsapp.net');
    return {
      type,
      label: 'Test message',
      sessionId,
      chatId,
      messageRef: { messageId: 'TEST', sender: chatId },
      data: {
        text: str('text', 'Hello'),
        // The same split a real message gets, so command flows can be tested.
        command: messageTrigger({ text: str('text', 'Hello') }).data['command'],
        args: messageTrigger({ text: str('text', 'Hello') }).data['args'],
        type: 'text',
        chatId,
        isGroup: chatId.endsWith('@g.us'),
        from: str('from', '254700000000'),
        fromJid: chatId,
        fromName: str('fromName', 'Test contact'),
        messageId: '',
        providerMessageId: 'TEST',
        sessionId: sessionId ?? '',
        media: null,
        timestamp: new Date().toISOString(),
      },
    };
  }
  return { type, label: 'Test run', sessionId, chatId: null, messageRef: null, data: { ...s } };
}

/** Runs the draft once. A dry run sends and writes nothing. A live run does everything. */
export async function testFlow(
  ctx: AppContext,
  workspaceId: string,
  id: string,
  body: FlowTestBody,
): Promise<{
  executionId: string | null;
  status: string;
  message: string | null;
  steps: Array<Record<string, unknown>>;
}> {
  const row = await getFlowRow(ctx.database.db, workspaceId, id);
  const engine = flowEngineOf(ctx);
  if (!engine) {
    throw new AppError('capability_unavailable', {
      message: 'This process does not run flows. Test runs need the worker, or ALLOV_ROLE=all.',
    });
  }
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  const issues = validateGraph(asGraph(row.draft), {
    maxNodes: settings.flows.maxNodes,
    callableFlowIds: null,
  });
  const first = issues.find((i) => i.level === 'error');
  if (first) throw new AppError('flow_invalid', { message: first.message });
  const graph = asGraph(row.draft);
  const live: LiveFlow = {
    id: row.id,
    workspaceId,
    name: row.name,
    scope: row.scope === 'session' ? 'session' : 'all',
    sessionId: row.sessionId,
    triggerType: triggerTypeOf(graph) ?? '',
    version: row.version,
    graph,
    compiled: compile(graph),
    settings: row.settings as FlowSettingsRecord,
    webhookTokenHash: null,
  };
  const trigger = sampleTrigger(
    live.triggerType,
    body,
    row.scope === 'session' ? row.sessionId : null,
  );
  const outcome = await engine.run(live, trigger, {
    mode: body.mode === 'live' ? 'test_live' : 'test_dry',
    inputs: body.sample,
  });
  return {
    executionId: outcome.executionId,
    status: outcome.status,
    message: outcome.message,
    steps: outcome.steps as unknown as Array<Record<string, unknown>>,
  };
}

const EXECUTIONS_LIST_LIMIT = 100;

export async function listExecutions(
  db: Executor,
  workspaceId: string,
  flowId: string,
  kind: string | undefined,
) {
  return db
    .select({
      id: flowExecutions.id,
      flowId: flowExecutions.flowId,
      kind: flowExecutions.kind,
      status: flowExecutions.status,
      triggerLabel: flowExecutions.triggerLabel,
      startedAt: flowExecutions.startedAt,
      durationMs: flowExecutions.durationMs,
      errorMessage: flowExecutions.errorMessage,
      light: sql<boolean>`coalesce((${flowExecutions.detail}->>'light')::boolean, false)`,
      failedStep: sql<string | null>`${flowExecutions.detail}->>'failedStep'`,
    })
    .from(flowExecutions)
    .where(
      and(
        eq(flowExecutions.workspaceId, workspaceId),
        eq(flowExecutions.flowId, flowId),
        kind
          ? eq(flowExecutions.kind, kind)
          : inArray(flowExecutions.kind, ['success', 'failed', 'test']),
      ),
    )
    .orderBy(sql`${flowExecutions.startedAt} desc`)
    .limit(EXECUTIONS_LIST_LIMIT);
}

export async function getExecution(db: Executor, workspaceId: string, flowId: string, id: string) {
  const rows = await db
    .select()
    .from(flowExecutions)
    .where(
      and(
        eq(flowExecutions.workspaceId, workspaceId),
        eq(flowExecutions.flowId, flowId),
        eq(flowExecutions.id, id),
      ),
    )
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

/** The runs on the other end of an error report, when they are still kept. */
export async function linkedRuns(
  db: Executor,
  workspaceId: string,
  run: { runId: string | null; sourceRunId: string | null },
) {
  const find = async (column: 'runId' | 'sourceRunId', value: string | null) => {
    if (!value) return null;
    const rows = await db
      .select({ flowId: flowExecutions.flowId, executionId: flowExecutions.id })
      .from(flowExecutions)
      .where(and(eq(flowExecutions.workspaceId, workspaceId), eq(flowExecutions[column], value)))
      .limit(1);
    return rows[0] ?? null;
  };
  return {
    sourceRun: await find('runId', run.sourceRunId),
    errorRun: await find('sourceRunId', run.runId),
  };
}
