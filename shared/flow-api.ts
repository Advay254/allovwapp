import { Type, type Static } from '@sinclair/typebox';
import { FLOW_NODE_TYPES } from './flow-nodes.js';

export const FlowNodeSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 40 }),
    type: Type.Union(FLOW_NODE_TYPES.map((t) => Type.Literal(t))),
    name: Type.String({ minLength: 1, maxLength: 60 }),
    position: Type.Object({ x: Type.Number(), y: Type.Number() }),
    config: Type.Record(Type.String(), Type.Unknown()),
    retries: Type.Optional(Type.Integer({ minimum: 0, maximum: 5 })),
    retryWaitSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 5 })),
    errorBranch: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const FlowEdgeSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 80 }),
    source: Type.String({ minLength: 1, maxLength: 40 }),
    sourceHandle: Type.String({ minLength: 1, maxLength: 40 }),
    target: Type.String({ minLength: 1, maxLength: 40 }),
  },
  { additionalProperties: false },
);

export const FlowGraphSchema = Type.Object(
  {
    nodes: Type.Array(FlowNodeSchema, { maxItems: 300 }),
    edges: Type.Array(FlowEdgeSchema, { maxItems: 1000 }),
  },
  { additionalProperties: false },
);

export const FlowSettingsBodySchema = Type.Object(
  {
    timeoutMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 1440 })),
    saveSuccess: Type.Optional(Type.Boolean()),
    saveFailed: Type.Optional(Type.Boolean()),
    saveTest: Type.Optional(Type.Boolean()),
    errorFlowId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
  },
  { additionalProperties: false },
);

const Scope = Type.Union([Type.Literal('all'), Type.Literal('session')]);

export const FlowCreateSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 80 }),
    description: Type.Optional(Type.String({ maxLength: 500 })),
    scope: Type.Optional(Scope),
    sessionId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
    graph: Type.Optional(FlowGraphSchema),
  },
  { additionalProperties: false },
);

export const FlowUpdateSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
    description: Type.Optional(Type.String({ maxLength: 500 })),
    scope: Type.Optional(Scope),
    sessionId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
    graph: Type.Optional(FlowGraphSchema),
    settings: Type.Optional(FlowSettingsBodySchema),
  },
  { additionalProperties: false },
);

export const FlowIssueSchema = Type.Object({
  level: Type.Union([Type.Literal('error'), Type.Literal('warning')]),
  nodeId: Type.Union([Type.String(), Type.Null()]),
  message: Type.String(),
});

export const FlowSummarySchema = Type.Object({
  id: Type.String(),
  name: Type.String(),
  description: Type.String(),
  scope: Scope,
  sessionId: Type.Union([Type.String(), Type.Null()]),
  triggerType: Type.Union([Type.String(), Type.Null()]),
  published: Type.Boolean(),
  hasChanges: Type.Boolean(),
  archived: Type.Boolean(),
  version: Type.Integer(),
  publishedAt: Type.Union([Type.String(), Type.Null()]),
  updatedAt: Type.String(),
  started24h: Type.Integer(),
  failed24h: Type.Integer(),
  /** The newest live run, or null when the flow has not run yet. */
  lastRun: Type.Union([
    Type.Object({
      at: Type.String(),
      status: Type.Union([Type.Literal('succeeded'), Type.Literal('failed')]),
      message: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Null(),
  ]),
  /** The newest failed live run, even when later runs succeeded. */
  lastFailure: Type.Union([
    Type.Object({
      at: Type.String(),
      step: Type.Union([Type.String(), Type.Null()]),
      message: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Null(),
  ]),
  /** Who last created or changed the flow: a person, or an API key with its source. */
  createdBy: Type.Union([Type.String(), Type.Null()]),
});

export const FlowDetailSchema = Type.Composite([
  FlowSummarySchema,
  Type.Object({
    graph: FlowGraphSchema,
    settings: FlowSettingsBodySchema,
    hasWebhookToken: Type.Boolean(),
    issues: Type.Array(FlowIssueSchema),
  }),
]);

export const FlowListSchema = Type.Object({ items: Type.Array(FlowSummarySchema) });

export const FlowPublishResultSchema = Type.Object({
  flow: FlowDetailSchema,
  /** Set only when a webhook trigger was published for the first time. Shown once. */
  webhookToken: Type.Union([Type.String(), Type.Null()]),
});

export const WebhookTokenResultSchema = Type.Object({ token: Type.String(), path: Type.String() });

export const FlowTestSchema = Type.Object(
  {
    mode: Type.Union([Type.Literal('dry'), Type.Literal('live')]),
    sessionId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
    /** Sample data for {{trigger.*}}. Messages use text, chatId and from. */
    sample: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: false },
);

export const FlowExecutionSummarySchema = Type.Object({
  id: Type.String(),
  flowId: Type.String(),
  kind: Type.Union([Type.Literal('success'), Type.Literal('failed'), Type.Literal('test')]),
  status: Type.String(),
  triggerLabel: Type.String(),
  startedAt: Type.String(),
  durationMs: Type.Union([Type.Integer(), Type.Null()]),
  errorMessage: Type.Union([Type.String(), Type.Null()]),
  /** True when only the outcome of each step was kept, not what went in or out. */
  light: Type.Boolean(),
  failedStep: Type.Union([Type.String(), Type.Null()]),
});

const RunLinkSchema = Type.Union([
  Type.Object({ flowId: Type.String(), executionId: Type.String() }),
  Type.Null(),
]);

export const FlowExecutionDetailSchema = Type.Composite([
  FlowExecutionSummarySchema,
  Type.Object({
    detail: Type.Record(Type.String(), Type.Unknown()),
    /** The failed run that started this error flow run. */
    sourceRun: RunLinkSchema,
    /** The error flow run that this failed run started. */
    errorRun: RunLinkSchema,
  }),
]);

export const FlowTestResultSchema = Type.Object({
  executionId: Type.Union([Type.String(), Type.Null()]),
  status: Type.String(),
  message: Type.Union([Type.String(), Type.Null()]),
  steps: Type.Array(Type.Record(Type.String(), Type.Unknown())),
});

/** What the Overview widget shows: live flows, recent runs and the newest failure. */
export const FlowsOverviewSchema = Type.Object({
  live: Type.Integer(),
  runs24h: Type.Integer(),
  failed24h: Type.Integer(),
  lastFailure: Type.Union([
    Type.Object({
      flowId: Type.String(),
      flowName: Type.String(),
      at: Type.String(),
      message: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Null(),
  ]),
});

/** Step states of the run an open editor is watching, read from the database. */
export const FlowProgressSchema = Type.Object({
  runId: Type.Union([Type.String(), Type.Null()]),
  state: Type.Union([
    Type.Literal('idle'),
    Type.Literal('running'),
    Type.Literal('succeeded'),
    Type.Literal('failed'),
  ]),
  reason: Type.Union([Type.String(), Type.Null()]),
  steps: Type.Array(
    Type.Object({
      nodeId: Type.String(),
      state: Type.String(),
      message: Type.Union([Type.String(), Type.Null()]),
      untilMs: Type.Union([Type.Integer(), Type.Null()]),
    }),
  ),
});

export const FlowArchiveSchema = Type.Object(
  { unpublish: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);

export const FlowDependentsSchema = Type.Object({
  errorReports: Type.Array(Type.Object({ id: Type.String(), name: Type.String() })),
  callers: Type.Array(Type.Object({ id: Type.String(), name: Type.String() })),
});

export const FlowExportSchema = Type.Object({
  format: Type.Literal('allov-flow'),
  version: Type.Integer(),
  name: Type.String(),
  description: Type.String(),
  graph: FlowGraphSchema,
});

export const FlowExecutionListSchema = Type.Object({
  items: Type.Array(FlowExecutionSummarySchema),
});

export type FlowsOverview = Static<typeof FlowsOverviewSchema>;
export type FlowProgress = Static<typeof FlowProgressSchema>;
export type FlowGraphBody = Static<typeof FlowGraphSchema>;
export type FlowSummary = Static<typeof FlowSummarySchema>;
export type FlowDetail = Static<typeof FlowDetailSchema>;
export type FlowSettingsBody = Static<typeof FlowSettingsBodySchema>;
export type FlowExecutionSummary = Static<typeof FlowExecutionSummarySchema>;
export type FlowExecutionDetail = Static<typeof FlowExecutionDetailSchema>;
export type FlowTestBody = Static<typeof FlowTestSchema>;
export type FlowIssueBody = Static<typeof FlowIssueSchema>;
