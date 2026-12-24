import { Type } from '@sinclair/typebox';
import { FlowCreateSchema, FlowTestSchema, FlowUpdateSchema } from '@allov/shared';
import type { McpTool } from './mcp-types.js';

const Id = Type.String({ format: 'uuid', description: 'The id of the flow.' });
const flowOnly = Type.Object({ flowId: Id }, { additionalProperties: false });
const str = (v: unknown): string => String(v);
const rest = (a: Record<string, unknown>, drop: string[]) =>
  Object.fromEntries(Object.entries(a).filter(([k]) => !drop.includes(k)));

/** A webhook address secret is shown once, to a person. It never goes out through MCP. */
function withoutWebhookToken(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result;
  const copy: Record<string, unknown> = { ...(result as Record<string, unknown>) };
  if (typeof copy['webhookToken'] === 'string') {
    copy['webhookToken'] = null;
    copy['note'] = 'A secret webhook address was created. Read it once from the dashboard.';
  }
  return copy;
}

const flowPath = (a: Record<string, unknown>, tail = '') => `/flows/${str(a['flowId'])}${tail}`;

export const FLOW_TOOLS: McpTool[] = [
  {
    name: 'flows_list',
    description: 'List flows. state is active, draft, archived or all.',
    scope: 'flows:read',
    input: Type.Object(
      {
        state: Type.Optional(
          Type.Union(['active', 'draft', 'archived', 'all'].map((s) => Type.Literal(s))),
        ),
      },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'GET', path: '/flows', query: a }),
  },
  {
    name: 'flows_get',
    description: 'Get one flow with its graph, settings and validation issues.',
    scope: 'flows:read',
    input: flowOnly,
    call: (a) => ({ method: 'GET', path: flowPath(a) }),
  },
  {
    name: 'flows_create',
    description: 'Create a draft flow. It does not run until it is published.',
    scope: 'flows:write',
    input: FlowCreateSchema,
    call: (a) => ({ method: 'POST', path: '/flows', body: a }),
  },
  {
    name: 'flows_update_draft',
    description:
      'Change the draft of a flow: name, graph or settings. Live flows keep running as published.',
    scope: 'flows:write',
    input: Type.Composite([flowOnly, FlowUpdateSchema]),
    call: (a) => ({ method: 'PATCH', path: flowPath(a), body: rest(a, ['flowId']) }),
  },
  {
    name: 'flows_validate',
    description: 'Check a flow draft. Returns the issues that block publishing, if any.',
    scope: 'flows:read',
    input: flowOnly,
    call: (a) => ({ method: 'GET', path: flowPath(a) }),
    clean: (r) => ({ issues: (r as { issues?: unknown }).issues ?? [] }),
  },
  {
    name: 'flows_test_run',
    description:
      'Run the draft once. mode dry sends and writes nothing. mode live does real work. The result has executionId null unless the flow setting save test runs is on, and an unsaved test run is not listed in run history.',
    scope: 'flows:write',
    input: Type.Composite([flowOnly, FlowTestSchema]),
    call: (a) => ({ method: 'POST', path: flowPath(a, '/test'), body: rest(a, ['flowId']) }),
  },
  {
    name: 'flows_publish',
    description: 'Publish the draft so the flow starts running.',
    scope: 'flows:write',
    input: flowOnly,
    call: (a) => ({ method: 'POST', path: flowPath(a, '/publish') }),
    clean: withoutWebhookToken,
  },
  {
    name: 'flows_unpublish',
    description: 'Stop a live flow from running. The draft is kept.',
    scope: 'flows:write',
    input: flowOnly,
    call: (a) => ({ method: 'POST', path: flowPath(a, '/unpublish') }),
  },
  {
    name: 'flows_archive',
    description:
      'Archive a flow. A live flow needs unpublish true. An archived flow can then be deleted.',
    scope: 'flows:write',
    input: Type.Object(
      { flowId: Id, unpublish: Type.Optional(Type.Boolean()) },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'POST', path: flowPath(a, '/archive'), body: rest(a, ['flowId']) }),
  },
  {
    name: 'flows_unarchive',
    description: 'Restore an archived flow as a draft.',
    scope: 'flows:write',
    input: flowOnly,
    call: (a) => ({ method: 'POST', path: flowPath(a, '/unarchive') }),
  },
  {
    name: 'flows_run_history',
    description: 'List saved runs of a flow. kind is success, failed or test.',
    scope: 'flows:read',
    input: Type.Object(
      {
        flowId: Id,
        kind: Type.Optional(Type.Union(['success', 'failed', 'test'].map((k) => Type.Literal(k)))),
      },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'GET', path: flowPath(a, '/executions'), query: rest(a, ['flowId']) }),
  },
  {
    name: 'flows_run_detail',
    description: 'Read one saved run with the result of every step.',
    scope: 'flows:read',
    input: Type.Object(
      { flowId: Id, executionId: Type.String({ format: 'uuid' }) },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'GET', path: flowPath(a, `/executions/${str(a['executionId'])}`) }),
  },
];
