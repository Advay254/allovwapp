import { Type, type Static } from '@sinclair/typebox';
import { CONFIRM_ACTIONS, PRESENCE_STATES, PURGE_TARGETS } from './constants.js';

const UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const Uuid = Type.String({ pattern: UUID_PATTERN });
const NullableString = Type.Union([Type.String(), Type.Null()]);

// Step up confirmation ------------------------------------------------------------------------

export const ConfirmBodySchema = Type.Object(
  {
    password: Type.String({ minLength: 1, maxLength: 256 }),
    action: Type.Union(CONFIRM_ACTIONS.map((a) => Type.Literal(a))),
    targetId: Type.String({ minLength: 1, maxLength: 64 }),
  },
  { additionalProperties: false },
);
export const ConfirmResultSchema = Type.Object({
  token: Type.String(),
  expiresInSeconds: Type.Integer(),
});
export type ConfirmResult = Static<typeof ConfirmResultSchema>;

// Message actions -----------------------------------------------------------------------------

export const ReactionBodySchema = Type.Object(
  { emoji: Type.String({ maxLength: 16 }) },
  { additionalProperties: false },
);
export const EditBodySchema = Type.Object(
  { text: Type.String({ minLength: 1, maxLength: 4096 }) },
  { additionalProperties: false },
);
export const PresenceBodySchema = Type.Object(
  {
    to: Type.String({ minLength: 5, maxLength: 64 }),
    state: Type.Union(PRESENCE_STATES.map((s) => Type.Literal(s))),
  },
  { additionalProperties: false },
);
export const ReadBodySchema = Type.Object(
  { chatId: Type.String({ minLength: 5, maxLength: 80 }) },
  { additionalProperties: false },
);
export const MessageParamsSchema = Type.Object(
  { id: Uuid, messageId: Uuid },
  { additionalProperties: false },
);

// Chats ---------------------------------------------------------------------------------------

export const ChatSchema = Type.Object({
  sessionId: Uuid,
  chatId: Type.String(),
  name: NullableString,
  isGroup: Type.Boolean(),
  /** Saved name, else push name, else number, else "Unknown contact". The subject for a group. */
  title: Type.String(),
  /** The number with a plus sign, only when really known. */
  numberLine: NullableString,
  memberCount: Type.Union([Type.Integer(), Type.Null()]),
  /** Automation is paused for this chat until this time. */
  pausedUntil: NullableString,
  lastText: NullableString,
  lastType: NullableString,
  lastDirection: NullableString,
  lastAt: Type.String(),
  unread: Type.Integer(),
  messageCount: Type.Integer(),
});
export const ChatListQuerySchema = Type.Object(
  {
    sessionId: Uuid,
    q: Type.Optional(Type.String({ maxLength: 64 })),
    before: Type.Optional(Type.String({ minLength: 10, maxLength: 40 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);
export const ChatPauseBodySchema = Type.Object(
  {
    sessionId: Uuid,
    chatId: Type.String({ minLength: 5, maxLength: 80 }),
    paused: Type.Boolean(),
  },
  { additionalProperties: false },
);
export const ChatListSchema = Type.Object({
  items: Type.Array(ChatSchema),
  nextBefore: NullableString,
});
export const ThreadQuerySchema = Type.Object(
  {
    sessionId: Uuid,
    chatId: Type.String({ minLength: 5, maxLength: 80 }),
    before: Type.Optional(Type.String({ minLength: 10, maxLength: 40 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);
export type ChatDto = Static<typeof ChatSchema>;
export type ChatList = Static<typeof ChatListSchema>;

// Statuses ------------------------------------------------------------------------------------

export const StatusItemSchema = Type.Object({
  id: Uuid,
  sessionId: Uuid,
  senderJid: Type.String(),
  senderName: NullableString,
  type: Type.String(),
  text: NullableString,
  mimetype: NullableString,
  size: Type.Union([Type.Integer(), Type.Null()]),
  hasFile: Type.Boolean(),
  /** Why the file of this status was not kept, in plain words. */
  failure: NullableString,
  postedAt: Type.String(),
  expiresAt: Type.String(),
});
export const StatusGroupSchema = Type.Object({
  senderJid: Type.String(),
  senderName: NullableString,
  latestAt: Type.String(),
  items: Type.Array(StatusItemSchema),
});
export const StatusListQuerySchema = Type.Object(
  { sessionId: Type.Optional(Uuid) },
  { additionalProperties: false },
);
export const StatusListSchema = Type.Object({
  groups: Type.Array(StatusGroupSchema),
  storageReady: Type.Boolean(),
});
/** What a capture page shows above its list: is it working, and why might it be empty. */
export const CaptureDiagnosticsSchema = Type.Object({
  receiving: Type.Boolean(),
  connectedSessions: Type.Integer(),
  totalSessions: Type.Integer(),
  /** The time of the newest item received, or null when nothing has arrived. */
  lastAt: Type.Union([Type.String(), Type.Null()]),
  storageReady: Type.Boolean(),
  /** Whether saving is switched on. Always true for statuses. */
  captureOn: Type.Boolean(),
  itemCount: Type.Integer(),
  reasons: Type.Array(Type.String()),
});
export type CaptureDiagnostics = Static<typeof CaptureDiagnosticsSchema>;

export type StatusItem = Static<typeof StatusItemSchema>;
export type StatusList = Static<typeof StatusListSchema>;

// Overview ------------------------------------------------------------------------------------

export const OverviewQuerySchema = Type.Object(
  { hours: Type.Optional(Type.Integer({ minimum: 6, maximum: 720 })) },
  { additionalProperties: false },
);
export const OverviewSchema = Type.Object({
  hours: Type.Integer(),
  totals: Type.Object({
    sent: Type.Integer(),
    received: Type.Integer(),
    failed: Type.Integer(),
    webhooksOk: Type.Integer(),
    webhooksFailed: Type.Integer(),
  }),
  series: Type.Array(
    Type.Object({ hour: Type.String(), sent: Type.Integer(), received: Type.Integer() }),
  ),
  delivery: Type.Object({
    queued: Type.Integer(),
    sent: Type.Integer(),
    delivered: Type.Integer(),
    read: Type.Integer(),
    failed: Type.Integer(),
  }),
  sessions: Type.Array(
    Type.Object({
      id: Uuid,
      name: Type.String(),
      status: Type.String(),
      uptimePercent: Type.Union([Type.Number(), Type.Null()]),
    }),
  ),
  topChats: Type.Array(
    Type.Object({
      sessionId: Uuid,
      chatId: Type.String(),
      name: NullableString,
      messageCount: Type.Integer(),
    }),
  ),
  activity: Type.Array(
    Type.Object({
      id: Uuid,
      action: Type.String(),
      actor: NullableString,
      createdAt: Type.String(),
    }),
  ),
  checklist: Type.Object({
    sessionCreated: Type.Boolean(),
    sessionLinked: Type.Boolean(),
    apiKeyCreated: Type.Boolean(),
    webhookCreated: Type.Boolean(),
    messageSent: Type.Boolean(),
  }),
});
export type Overview = Static<typeof OverviewSchema>;

// Storage and data ----------------------------------------------------------------------------

export const StorageTestSchema = Type.Object({ ok: Type.Boolean(), message: Type.String() });

export const AiModelsBodySchema = Type.Object({
  baseUrl: Type.String({ maxLength: 500 }),
  apiKey: Type.Optional(Type.String({ maxLength: 500 })),
});

export const AiModelsResultSchema = Type.Object({
  ok: Type.Boolean(),
  message: Type.String(),
  /** False when the endpoint has no model list, so the person can type a name instead. */
  listAvailable: Type.Boolean(),
  models: Type.Array(Type.String()),
});
export const PurgeBodySchema = Type.Object(
  { targets: Type.Array(Type.Union(PURGE_TARGETS.map((t) => Type.Literal(t))), { minItems: 1 }) },
  { additionalProperties: false },
);
export const PurgeResultSchema = Type.Object({
  ok: Type.Boolean(),
  removed: Type.Record(Type.String(), Type.Integer()),
});

export const PasswordChangeBodySchema = Type.Object(
  {
    currentPassword: Type.String({ minLength: 1, maxLength: 256 }),
    newPassword: Type.String({ minLength: 12, maxLength: 256 }),
  },
  { additionalProperties: false },
);

export const WebhookTestBodySchema = Type.Object({}, { additionalProperties: false });
