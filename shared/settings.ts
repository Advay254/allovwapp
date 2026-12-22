import { MEDIA_LIMITS } from './constants.js';
import { Type, type Static, type TObject, type TProperties } from '@sinclair/typebox';

/**
 * Everything an operator may tune. One schema is the single source for the defaults, the
 * validation on the server, the Settings page and the OpenAPI document.
 */

const int = (minimum: number, maximum: number, description: string) =>
  Type.Integer({ minimum, maximum, description });

export const SecuritySettingsSchema = Type.Object(
  {
    publicPerMinute: int(
      5,
      10_000,
      'Requests per minute from one address to public pages and documentation.',
    ),
    signInPerMinute: int(3, 1000, 'Sign in requests per minute from one address.'),
    userPerMinute: int(30, 100_000, 'Requests per minute for one signed in dashboard user.'),
    apiKeyPerMinute: int(30, 100_000, 'Requests per minute for one API key.'),
    sessionSendPerMinute: int(1, 10_000, 'Messages a single session may accept per minute.'),
    heavyPerMinute: int(
      1,
      600,
      'Most heavy actions (AI, tools, uploads, flow tests) one person or key may start in a minute.',
    ),
  },
  { additionalProperties: false },
);

export const HumanLikeSettingsSchema = Type.Object(
  {
    enabled: Type.Boolean({ description: 'Show typing or recording before every send.' }),
    minMs: int(300, 60_000, 'Shortest time the typing or recording indicator is shown.'),
    maxMs: int(1000, 120_000, 'Longest time the typing or recording indicator is shown.'),
    speed: Type.Number({
      minimum: 0.25,
      maximum: 4,
      description: 'Typing speed. 1 is average, 2 is twice as fast.',
    }),
  },
  { additionalProperties: false },
);

export const MessagingSettingsSchema = Type.Object(
  {
    duplicateWindowSeconds: int(
      0,
      86_400,
      'Refuse the same content to the same person inside this window. 0 turns the rule off.',
    ),
    warmupNewSessions: Type.Boolean({
      description: 'Start warm-up automatically when a number is linked for the first time.',
    }),
    autoPauseEnabled: Type.Boolean({
      description: 'Hold a session own sends when most of its recent sends fail.',
    }),
    autoPausePercent: int(10, 100, 'Failed share of recent sends that pauses a session.'),
    keepDeleted: Type.Boolean({
      description: 'Keep messages that a person deleted for everyone, marked as deleted.',
    }),
    bulkEnabled: Type.Boolean({
      description: 'Refuse identical content sent to many different people.',
    }),
    bulkWindowMinutes: int(1, 1440, 'How far back the bulk rule looks.'),
    bulkMaxRecipients: int(
      2,
      1000,
      'Different people the same content may reach inside the window.',
    ),
    humanLike: HumanLikeSettingsSchema,
    paceMinMs: int(0, 600_000, 'Shortest wait between two sends from one session.'),
    paceMaxMs: int(0, 600_000, 'Longest wait between two sends from one session.'),
    perMinuteCap: int(1, 600, 'Most messages one session sends in a minute.'),
    perHourCap: int(10, 10_000, 'Most messages one session sends in an hour.'),
    perDayCap: int(50, 100_000, 'Most messages one session sends in a day.'),
    warmupStartCap: int(10, 10_000, 'Daily cap on the first day of warm-up.'),
    warmupDays: int(1, 90, 'Days a warm-up takes to reach the normal daily cap.'),
    slowdownEnabled: Type.Boolean({
      description: 'Slow a session down when its sends start failing.',
    }),
    slowdownFailurePercent: int(5, 100, 'Failed share of recent sends that triggers a slowdown.'),
    slowdownMinSample: int(5, 1000, 'Recent sends needed before a slowdown can trigger.'),
    slowdownWindowMinutes: int(5, 1440, 'How far back failures are counted.'),
  },
  { additionalProperties: false },
);

export const StorageSettingsSchema = Type.Object(
  {
    endpoint: Type.String({
      maxLength: 300,
      description: 'S3 compatible endpoint, for example https://s3.example.com.',
    }),
    bucket: Type.String({ maxLength: 120, description: 'Bucket that holds status files.' }),
    region: Type.String({ maxLength: 60, description: 'Region name, often auto or us-east-1.' }),
    accessKeyId: Type.String({ maxLength: 200, description: 'Access key id.' }),
    publicBaseUrl: Type.String({
      maxLength: 300,
      description:
        'Optional public address of the bucket. Leave empty to serve files through this service.',
    }),
  },
  { additionalProperties: false },
);

export const RetentionSettingsSchema = Type.Object(
  {
    statusHours: int(1, 720, 'Hours a status and its stored file are kept.'),
    viewOnceHours: int(1, 720, 'Hours a captured view once file is kept.'),
    captureViewOnce: Type.Boolean({
      description:
        'Save every view once picture, video and voice note that arrives, in the bucket, until it expires.',
    }),
    temporaryHours: int(
      1,
      720,
      'Hours messages, chats, webhook events and other temporary data are kept.',
    ),
    auditDays: int(1, 3650, 'Days audit entries are kept.'),
    clearWebhookPayloadOnSuccess: Type.Boolean({
      description: 'Remove the stored payload of a webhook delivery once it succeeded.',
    }),
  },
  { additionalProperties: false },
);

export const FlowSettingsSchema = Type.Object(
  {
    maxNodes: int(5, 300, 'Most steps one flow may have.'),
    defaultTimeoutMinutes: int(
      1,
      1440,
      'Minutes a run may last when a flow sets no time of its own.',
    ),
    maxTimeoutMinutes: int(1, 1440, 'The longest time any flow may set for its runs.'),
    maxSteps: int(10, 5000, 'Most steps one run may execute before it is stopped.'),
    maxConcurrentRuns: int(1, 500, 'Runs that may be active at once. More wait in line.'),
    maxCallDepth: int(1, 8, 'How deep flows may call other flows.'),
    httpTimeoutSeconds: int(1, 120, 'Longest time one HTTP request step waits for an answer.'),
    httpMaxResponseKb: int(1, 4096, 'Largest answer an HTTP request step reads, in kilobytes.'),
    memoryDefaultExpiryHours: int(1, 720, 'Hours a remembered value lasts when no time is set.'),
    memoryMaxExpiryHours: int(1, 720, 'Longest time a remembered value may last.'),
    memoryMaxKeyBytes: int(8, 256, 'Longest memory key, in bytes.'),
    memoryMaxValueBytes: int(64, 65_536, 'Largest remembered value, in bytes.'),
    memoryMaxKeysPerChat: int(1, 500, 'Values remembered per chat.'),
    memoryMaxKeysTotal: int(10, 100_000, 'Values remembered in the whole workspace.'),
    maxAiHistory: int(0, 100, 'Most earlier messages an AI step may include.'),
  },
  { additionalProperties: false },
);

export const AiSettingsSchema = Type.Object(
  {
    baseUrl: Type.String({
      maxLength: 300,
      description: 'OpenAI compatible endpoint, for example https://api.openai.com/v1.',
    }),
    model: Type.String({ maxLength: 120, description: 'Default model for AI reply steps.' }),
    allowPrivateNetwork: Type.Boolean({
      description: 'Let AI steps reach a private network address, such as a model on this server.',
    }),
  },
  { additionalProperties: false },
);

export const McpSettingsSchema = Type.Object(
  {
    enabled: Type.Boolean({ description: 'Let AI clients connect to the MCP endpoint.' }),
  },
  { additionalProperties: false },
);

export const ToolSettingsSchema = Type.Object(
  {
    largestFileMb: int(
      MEDIA_LIMITS.minMb,
      MEDIA_LIMITS.ceilingMb,
      'Largest file that may be sent, received or downloaded, in megabytes.',
    ),
    cobaltUrl: Type.String({ maxLength: 300, description: 'Download server address (Cobalt).' }),
    maxConversions: int(1, 4, 'Sticker videos converted at the same time.'),
    conversionSeconds: int(10, 120, 'Longest time one conversion may take, in seconds.'),
    communityDownloads: Type.Boolean({
      description: 'Use community download servers when yours is empty or fails.',
    }),
    videoEffects: Type.Boolean({ description: 'Allow smooth motion and slow motion tools.' }),
  },
  { additionalProperties: false },
);

export const SettingsSchema = Type.Object(
  {
    security: SecuritySettingsSchema,
    messaging: MessagingSettingsSchema,
    storage: StorageSettingsSchema,
    retention: RetentionSettingsSchema,
    flows: FlowSettingsSchema,
    ai: AiSettingsSchema,
    mcp: McpSettingsSchema,
    tools: ToolSettingsSchema,
  },
  { additionalProperties: false },
);
export type Settings = Static<typeof SettingsSchema>;

function partial<T extends TProperties>(schema: TObject<T>) {
  return Type.Partial(schema, { additionalProperties: false });
}

export const SettingsPatchSchema = Type.Object(
  {
    security: Type.Optional(partial(SecuritySettingsSchema)),
    messaging: Type.Optional(
      Type.Partial(
        Type.Object({
          ...MessagingSettingsSchema.properties,
          humanLike: partial(HumanLikeSettingsSchema),
        }),
        { additionalProperties: false },
      ),
    ),
    storage: Type.Optional(partial(StorageSettingsSchema)),
    retention: Type.Optional(partial(RetentionSettingsSchema)),
    flows: Type.Optional(partial(FlowSettingsSchema)),
    ai: Type.Optional(partial(AiSettingsSchema)),
    mcp: Type.Optional(partial(McpSettingsSchema)),
    tools: Type.Optional(partial(ToolSettingsSchema)),
    /** Write only. Empty removes it. */
    thenaApiKey: Type.Optional(Type.String({ maxLength: 500 })),
    cobaltApiKey: Type.Optional(Type.String({ maxLength: 500 })),
    /** Write only. Empty removes it. */
    aiApiKey: Type.Optional(Type.String({ maxLength: 500 })),
    /** Write only. A name with an empty value is removed. Names are letters, digits and underscores. */
    flowSecrets: Type.Optional(
      Type.Record(
        Type.String({ pattern: '^[A-Za-z_][A-Za-z0-9_]{0,39}$' }),
        Type.String({ maxLength: 2000 }),
        {
          maxProperties: 50,
        },
      ),
    ),
    /** Write only. An empty string removes the stored secret. */
    storageSecretAccessKey: Type.Optional(Type.String({ maxLength: 300 })),
  },
  { additionalProperties: false },
);
export type SettingsPatch = Static<typeof SettingsPatchSchema>;

export const SettingsViewSchema = Type.Object({
  downloadKeySet: Type.Boolean(),
  thenaKeySet: Type.Boolean(),
  values: SettingsSchema,
  defaults: SettingsSchema,
  /** The secret itself is never returned, only whether one is stored. */
  storageSecretSet: Type.Boolean(),
  storageReady: Type.Boolean(),
  aiKeySet: Type.Boolean(),
  /** Names only. Values are never returned. */
  flowSecretNames: Type.Array(Type.String()),
});
export type SettingsView = Static<typeof SettingsViewSchema>;

export const SETTINGS_DEFAULTS: Settings = {
  security: {
    publicPerMinute: 60,
    signInPerMinute: 10,
    userPerMinute: 600,
    apiKeyPerMinute: 600,
    sessionSendPerMinute: 30,
    heavyPerMinute: 20,
  },
  messaging: {
    duplicateWindowSeconds: 60,
    warmupNewSessions: true,
    autoPauseEnabled: true,
    autoPausePercent: 60,
    keepDeleted: true,
    bulkEnabled: true,
    bulkWindowMinutes: 60,
    bulkMaxRecipients: 5,
    humanLike: { enabled: true, minMs: 900, maxMs: 9000, speed: 1 },
    paceMinMs: 2000,
    paceMaxMs: 6000,
    perMinuteCap: 15,
    perHourCap: 200,
    perDayCap: 1000,
    warmupStartCap: 50,
    warmupDays: 14,
    slowdownEnabled: true,
    slowdownFailurePercent: 25,
    slowdownMinSample: 10,
    slowdownWindowMinutes: 60,
  },
  storage: { endpoint: '', bucket: '', region: 'auto', accessKeyId: '', publicBaseUrl: '' },
  retention: {
    statusHours: 48,
    viewOnceHours: 48,
    captureViewOnce: true,
    temporaryHours: 25,
    auditDays: 90,
    clearWebhookPayloadOnSuccess: true,
  },
  flows: {
    maxNodes: 60,
    defaultTimeoutMinutes: 10,
    maxTimeoutMinutes: 60,
    maxSteps: 200,
    maxConcurrentRuns: 20,
    maxCallDepth: 3,
    httpTimeoutSeconds: 15,
    httpMaxResponseKb: 256,
    memoryDefaultExpiryHours: 24,
    memoryMaxExpiryHours: 168,
    memoryMaxKeyBytes: 64,
    memoryMaxValueBytes: 2048,
    memoryMaxKeysPerChat: 20,
    memoryMaxKeysTotal: 5000,
    maxAiHistory: 20,
  },
  ai: { baseUrl: '', model: '', allowPrivateNetwork: false },
  mcp: { enabled: true },
  tools: {
    largestFileMb: MEDIA_LIMITS.defaultMb,
    cobaltUrl: '',
    maxConversions: 2,
    conversionSeconds: 60,
    communityDownloads: true,
    videoEffects: false,
  },
};

/** Cross field rules the schema cannot express. Returns a sentence, or null when fine. */
export function settingsProblem(s: Settings): string | null {
  if (s.messaging.paceMaxMs < s.messaging.paceMinMs)
    return 'The longest send pace must not be shorter than the shortest.';
  if (
    s.messaging.perHourCap > s.messaging.perDayCap ||
    s.messaging.perMinuteCap > s.messaging.perHourCap
  )
    return 'The caps must rise from minute to hour to day.';
  if (s.messaging.humanLike.maxMs < s.messaging.humanLike.minMs) {
    return 'The longest typing time must not be shorter than the shortest.';
  }
  if (s.flows.maxTimeoutMinutes < s.flows.defaultTimeoutMinutes) {
    return 'The longest flow time must not be shorter than the default flow time.';
  }
  if (s.flows.memoryMaxExpiryHours < s.flows.memoryDefaultExpiryHours) {
    return 'The longest memory time must not be shorter than the default memory time.';
  }
  return null;
}
