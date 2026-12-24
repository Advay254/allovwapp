import { Type, type Static } from '@sinclair/typebox';
import {
  API_KEY_SCOPES,
  KEY_LIMITS,
  LINK_METHODS,
  LINK_STATES,
  MESSAGE_STATUSES,
  MESSAGE_TYPES,
  SENDABLE_TYPES,
  SESSION_STATUSES,
  WEBHOOK_EVENT_TYPES,
} from './constants.js';

const UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
export const Uuid = Type.String({ pattern: UUID_PATTERN });
export const NullableString = Type.Union([Type.String(), Type.Null()]);

export const RoleSchema = Type.Union([
  Type.Literal('owner'),
  Type.Literal('admin'),
  Type.Literal('developer'),
  Type.Literal('read_only'),
  Type.Literal('guest'),
]);

export const ErrorResponseSchema = Type.Object({
  error: Type.Object({ code: Type.String(), message: Type.String(), requestId: Type.String() }),
});

export const LoginBodySchema = Type.Object(
  {
    username: Type.String({ minLength: 1, maxLength: 64 }),
    password: Type.String({ minLength: 1, maxLength: 256 }),
  },
  { additionalProperties: false },
);

export const UserSchema = Type.Object({ id: Uuid, username: Type.String() });

export const WorkspaceSummarySchema = Type.Object({
  id: Uuid,
  name: Type.String(),
  role: RoleSchema,
});

export const SessionResponseSchema = Type.Object({
  user: UserSchema,
  workspaces: Type.Array(WorkspaceSummarySchema),
  csrfSecret: Type.String(),
  expiresAt: Type.String(),
  /** True for a new member or after a password reset. Only changing the password is allowed. */
  mustChangePassword: Type.Boolean(),
});

export const WorkspaceParamsSchema = Type.Object({ id: Uuid }, { additionalProperties: false });

export const WorkspaceSchema = Type.Object({
  id: Uuid,
  name: Type.String(),
  role: RoleSchema,
  memberCount: Type.Integer(),
  createdAt: Type.String(),
  updatedAt: Type.String(),
});

export const RenameBodySchema = Type.Object(
  { name: Type.String({ minLength: 1, maxLength: 60 }) },
  { additionalProperties: false },
);

export const AuditQuerySchema = Type.Object(
  {
    page: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000 })),
    pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  },
  { additionalProperties: false },
);

export const AuditEntrySchema = Type.Object({
  id: Uuid,
  action: Type.String(),
  actor: NullableString,
  targetType: NullableString,
  createdAt: Type.String(),
});

export const AuditPageSchema = Type.Object({
  items: Type.Array(AuditEntrySchema),
  page: Type.Integer(),
  pageSize: Type.Integer(),
  total: Type.Integer(),
});

export const StatusSchema = Type.Object({
  version: Type.String(),
  uptimeSeconds: Type.Integer(),
  database: Type.Object({
    status: Type.Union([Type.Literal('connecting'), Type.Literal('ready'), Type.Literal('error')]),
    lastCheckAt: NullableString,
    reason: NullableString,
  }),
  warnings: Type.Array(Type.String()),
});

export const SessionItemSchema = Type.Object({
  id: Uuid,
  userAgent: NullableString,
  ip: NullableString,
  createdAt: Type.String(),
  lastSeenAt: Type.String(),
  current: Type.Boolean(),
});

export const SessionListSchema = Type.Object({ items: Type.Array(SessionItemSchema) });

export const OkSchema = Type.Object({ ok: Type.Boolean() });
export const CountSchema = Type.Object({ ok: Type.Boolean(), count: Type.Integer() });

export const SessionIdParamsSchema = Type.Object({ id: Uuid }, { additionalProperties: false });

export type SessionResponse = Static<typeof SessionResponseSchema>;
export type WorkspaceSummary = Static<typeof WorkspaceSummarySchema>;
export type WorkspaceDto = Static<typeof WorkspaceSchema>;
export type AuditEntry = Static<typeof AuditEntrySchema>;
export type AuditPage = Static<typeof AuditPageSchema>;
export type StatusDto = Static<typeof StatusSchema>;
export type SessionItem = Static<typeof SessionItemSchema>;
export type SessionList = Static<typeof SessionListSchema>;

// ---------------------------------------------------------------------------------------------
// Core gateway (v1.1.0)
// ---------------------------------------------------------------------------------------------

export const Iso = Type.String();
export const NullableIso = Type.Union([Type.String(), Type.Null()]);
export const NullableInt = Type.Union([Type.Integer(), Type.Null()]);

const SessionStatusSchema = Type.Union(SESSION_STATUSES.map((value) => Type.Literal(value)));
const LinkMethodSchema = Type.Union(LINK_METHODS.map((value) => Type.Literal(value)));
const LinkStateSchema = Type.Union(LINK_STATES.map((value) => Type.Literal(value)));
const ScopeSchema = Type.Union(API_KEY_SCOPES.map((value) => Type.Literal(value)));
export const WebhookEventTypeSchema = Type.Union(
  WEBHOOK_EVENT_TYPES.map((value) => Type.Literal(value)),
);
export const MessageStatusSchema = Type.Union(MESSAGE_STATUSES.map((value) => Type.Literal(value)));
export const MessageTypeSchema = Type.Union(MESSAGE_TYPES.map((value) => Type.Literal(value)));
export const SendableTypeSchema = Type.Union(SENDABLE_TYPES.map((value) => Type.Literal(value)));
export const DirectionSchema = Type.Union([Type.Literal('inbound'), Type.Literal('outbound')]);

export const IdParamsSchema = Type.Object({ id: Uuid }, { additionalProperties: false });

// Sessions -------------------------------------------------------------------------------------

export const SessionNameBodySchema = Type.Object(
  { name: Type.String({ minLength: 1, maxLength: 60 }) },
  { additionalProperties: false },
);

export const GatewaySessionSchema = Type.Object({
  id: Uuid,
  name: Type.String(),
  status: SessionStatusSchema,
  desiredState: Type.String(),
  phoneNumber: NullableString,
  linked: Type.Boolean(),
  linkedAt: NullableIso,
  lastConnectedAt: NullableIso,
  lastDisconnectedAt: NullableIso,
  lastCloseCode: NullableInt,
  lastError: NullableString,
  reconnectStreak: Type.Integer(),
  retriesAnswered: Type.Integer(),
  retriesUnanswered: Type.Integer(),
  createdAt: Iso,
  updatedAt: Iso,
});

export const GatewaySessionListSchema = Type.Object({
  items: Type.Array(GatewaySessionSchema),
  maxSessions: Type.Integer(),
});

export const CapabilitySchema = Type.Object({
  id: Type.String(),
  description: Type.String(),
  available: Type.Boolean(),
});
export const CapabilityListSchema = Type.Object({ items: Type.Array(CapabilitySchema) });

export const LinkStartBodySchema = Type.Object(
  {
    method: Type.Optional(LinkMethodSchema),
    phone: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
  },
  { additionalProperties: false },
);

export const LinkStatusSchema = Type.Object({
  active: Type.Boolean(),
  state: Type.Union([LinkStateSchema, Type.Null()]),
  method: Type.Union([LinkMethodSchema, Type.Null()]),
  startedAt: NullableIso,
  expiresAt: NullableIso,
  secondsLeft: Type.Integer(),
  attemptsLeftThisHour: Type.Integer(),
  /** Only returned to people and keys that may change sessions, and only while the attempt is active. */
  pairingCode: Type.Union([Type.String(), Type.Null()]),
  qr: Type.Union([Type.String(), Type.Null()]),
  failureReason: NullableString,
  sessionStatus: SessionStatusSchema,
});

export const SessionEventSchema = Type.Object({
  id: Uuid,
  at: Iso,
  fromStatus: NullableString,
  toStatus: Type.String(),
  closeCode: NullableInt,
  reason: NullableString,
  socketUptimeSeconds: NullableInt,
});

export const SessionEventsQuerySchema = Type.Object(
  { limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })) },
  { additionalProperties: false },
);

export const SessionEventsSchema = Type.Object({
  items: Type.Array(SessionEventSchema),
  /** A plain sentence when the last drops are evenly spaced, otherwise null. */
  pattern: NullableString,
});

// API keys -------------------------------------------------------------------------------------

export const MediaLinkSchema = Type.Object({
  /** Works without a login until expiresAt. Treat it like a password for this one file. */
  url: Type.String(),
  expiresAt: Iso,
  fileName: Type.String(),
  mimetype: NullableString,
  size: NullableInt,
});

export const ApiKeyCreateBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 60 }),
    scopes: Type.Array(ScopeSchema, { minItems: 1, maxItems: API_KEY_SCOPES.length }),
    expiresInDays: Type.Optional(Type.Integer({ minimum: 1, maximum: KEY_LIMITS.maxExpiryDays })),
  },
  { additionalProperties: false },
);

export const ApiKeySchema = Type.Object({
  id: Uuid,
  name: Type.String(),
  prefix: Type.String(),
  scopes: Type.Array(Type.String()),
  lastUsedAt: NullableIso,
  revokedAt: NullableIso,
  createdAt: Iso,
  /** The member who created the key, when known. */
  createdBy: NullableString,
  /** Null means the key does not expire. */
  expiresAt: NullableIso,
  /** Set when another API key created this one. */
  createdByKeyId: NullableString,
});
export const ApiKeyListSchema = Type.Object({ items: Type.Array(ApiKeySchema) });
export const ApiKeyCreatedSchema = Type.Object({
  key: ApiKeySchema,
  /** Shown once. Only its SHA-256 hash is stored. */
  secret: Type.String(),
});

export type GatewaySession = Static<typeof GatewaySessionSchema>;
export type GatewaySessionList = Static<typeof GatewaySessionListSchema>;
export type CapabilityList = Static<typeof CapabilityListSchema>;
export type LinkStatus = Static<typeof LinkStatusSchema>;
export type SessionEventList = Static<typeof SessionEventsSchema>;
export type ApiKeyDto = Static<typeof ApiKeySchema>;
export type ApiKeyList = Static<typeof ApiKeyListSchema>;
export type ApiKeyCreated = Static<typeof ApiKeyCreatedSchema>;
