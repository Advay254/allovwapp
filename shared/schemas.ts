import { Type, type Static } from '@sinclair/typebox';
import {
  API_KEY_SCOPES,
  LINK_METHODS,
  LINK_STATES,
  MESSAGE_STATUSES,
  MESSAGE_TYPES,
  SENDABLE_TYPES,
  SESSION_STATUSES,
  MAX_TEXT_LENGTH,
  WEBHOOK_EVENT_TYPES,
} from './constants.js';

const UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const Uuid = Type.String({ pattern: UUID_PATTERN });
const NullableString = Type.Union([Type.String(), Type.Null()]);

export const RoleSchema = Type.Union([
  Type.Literal('owner'),
  Type.Literal('admin'),
  Type.Literal('developer'),
  Type.Literal('read_only'),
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

const Iso = Type.String();
const NullableIso = Type.Union([Type.String(), Type.Null()]);
const NullableInt = Type.Union([Type.Integer(), Type.Null()]);

const SessionStatusSchema = Type.Union(SESSION_STATUSES.map((value) => Type.Literal(value)));
const LinkMethodSchema = Type.Union(LINK_METHODS.map((value) => Type.Literal(value)));
const LinkStateSchema = Type.Union(LINK_STATES.map((value) => Type.Literal(value)));
const ScopeSchema = Type.Union(API_KEY_SCOPES.map((value) => Type.Literal(value)));
const WebhookEventTypeSchema = Type.Union(WEBHOOK_EVENT_TYPES.map((value) => Type.Literal(value)));
const MessageStatusSchema = Type.Union(MESSAGE_STATUSES.map((value) => Type.Literal(value)));
const MessageTypeSchema = Type.Union(MESSAGE_TYPES.map((value) => Type.Literal(value)));
const SendableTypeSchema = Type.Union(SENDABLE_TYPES.map((value) => Type.Literal(value)));
const DirectionSchema = Type.Union([Type.Literal('inbound'), Type.Literal('outbound')]);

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

export const ApiKeyCreateBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 60 }),
    scopes: Type.Array(ScopeSchema, { minItems: 1, maxItems: API_KEY_SCOPES.length }),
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
});
export const ApiKeyListSchema = Type.Object({ items: Type.Array(ApiKeySchema) });
export const ApiKeyCreatedSchema = Type.Object({
  key: ApiKeySchema,
  /** Shown once. Only its SHA-256 hash is stored. */
  secret: Type.String(),
});

// Messages -------------------------------------------------------------------------------------

const ContactCardSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 100 }),
    phone: Type.String({ minLength: 5, maxLength: 20 }),
  },
  { additionalProperties: false },
);

export const SendMessageBodySchema = Type.Object(
  {
    to: Type.String({ minLength: 5, maxLength: 64 }),
    type: Type.Optional(SendableTypeSchema),
    text: Type.Optional(Type.String({ maxLength: MAX_TEXT_LENGTH })),
    caption: Type.Optional(Type.String({ maxLength: 1024 })),
    url: Type.Optional(Type.String({ maxLength: 2048 })),
    fileName: Type.Optional(Type.String({ maxLength: 200 })),
    latitude: Type.Optional(Type.Number({ minimum: -90, maximum: 90 })),
    longitude: Type.Optional(Type.Number({ minimum: -180, maximum: 180 })),
    placeName: Type.Optional(Type.String({ maxLength: 120 })),
    address: Type.Optional(Type.String({ maxLength: 240 })),
    contact: Type.Optional(ContactCardSchema),
    /** The id of a stored message to reply to (quote). */
    replyTo: Type.Optional(Uuid),
    /** Set false to skip the typing or recording indicator for this request. */
    simulate: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const UploadQuerySchema = Type.Object(
  {
    to: Type.String({ minLength: 5, maxLength: 64 }),
    type: SendableTypeSchema,
    caption: Type.Optional(Type.String({ maxLength: 1024 })),
    fileName: Type.Optional(Type.String({ maxLength: 200 })),
    replyTo: Type.Optional(Uuid),
    simulate: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const MessageSchema = Type.Object({
  id: Uuid,
  sessionId: Uuid,
  direction: DirectionSchema,
  chatId: Type.String(),
  type: MessageTypeSchema,
  text: NullableString,
  mediaRef: NullableString,
  hasMedia: Type.Boolean(),
  mediaMimetype: NullableString,
  mediaFilename: NullableString,
  quotedProviderId: NullableString,
  emoji: NullableString,
  sender: NullableString,
  meta: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
  providerMessageId: NullableString,
  status: MessageStatusSchema,
  error: NullableString,
  idempotencyKey: NullableString,
  createdAt: Iso,
  sentAt: NullableIso,
  deliveredAt: NullableIso,
  readAt: NullableIso,
  editedAt: NullableIso,
  deletedAt: NullableIso,
});

export const MessageListQuerySchema = Type.Object(
  {
    sessionId: Type.Optional(Uuid),
    direction: Type.Optional(DirectionSchema),
    status: Type.Optional(MessageStatusSchema),
    chat: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    before: Type.Optional(Type.String({ minLength: 10, maxLength: 40 })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

export const MessageListSchema = Type.Object({
  items: Type.Array(MessageSchema),
  nextBefore: NullableString,
});

// Webhooks -------------------------------------------------------------------------------------

export const WebhookCreateBodySchema = Type.Object(
  {
    url: Type.String({ minLength: 8, maxLength: 2048 }),
    events: Type.Array(WebhookEventTypeSchema, {
      minItems: 1,
      maxItems: WEBHOOK_EVENT_TYPES.length,
    }),
    /** Only events of this session. Leave out for every session. */
    sessionId: Type.Optional(Uuid),
  },
  { additionalProperties: false },
);

export const WebhookUpdateBodySchema = Type.Object(
  {
    url: Type.Optional(Type.String({ minLength: 8, maxLength: 2048 })),
    events: Type.Optional(
      Type.Array(WebhookEventTypeSchema, { minItems: 1, maxItems: WEBHOOK_EVENT_TYPES.length }),
    ),
    active: Type.Optional(Type.Boolean()),
    sessionId: Type.Optional(Type.Union([Uuid, Type.Null()])),
  },
  { additionalProperties: false },
);

export const WebhookEndpointSchema = Type.Object({
  id: Uuid,
  url: Type.String(),
  events: Type.Array(Type.String()),
  sessionId: Type.Union([Uuid, Type.Null()]),
  active: Type.Boolean(),
  createdAt: Iso,
  updatedAt: Iso,
});
export const WebhookEndpointListSchema = Type.Object({ items: Type.Array(WebhookEndpointSchema) });
export const WebhookEndpointCreatedSchema = Type.Object({
  endpoint: WebhookEndpointSchema,
  /** Shown once. Use it to verify the X-Allov-Signature header. */
  secret: Type.String(),
});

export const DeliveryListQuerySchema = Type.Object(
  {
    endpointId: Type.Optional(Uuid),
    status: Type.Optional(
      Type.Union([Type.Literal('pending'), Type.Literal('delivered'), Type.Literal('failed')]),
    ),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

export const DeliverySchema = Type.Object({
  id: Uuid,
  endpointId: Uuid,
  eventId: Uuid,
  eventType: Type.String(),
  status: Type.Union([Type.Literal('pending'), Type.Literal('delivered'), Type.Literal('failed')]),
  attempts: Type.Integer(),
  nextAttemptAt: NullableIso,
  lastStatusCode: NullableInt,
  lastError: NullableString,
  createdAt: Iso,
  deliveredAt: NullableIso,
});
export const DeliveryListSchema = Type.Object({ items: Type.Array(DeliverySchema) });
export const DeliveryDetailSchema = Type.Intersect([
  DeliverySchema,
  Type.Object({ payload: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]) }),
]);

export type GatewaySession = Static<typeof GatewaySessionSchema>;
export type GatewaySessionList = Static<typeof GatewaySessionListSchema>;
export type CapabilityList = Static<typeof CapabilityListSchema>;
export type LinkStatus = Static<typeof LinkStatusSchema>;
export type SessionEventList = Static<typeof SessionEventsSchema>;
export type ApiKeyDto = Static<typeof ApiKeySchema>;
export type ApiKeyList = Static<typeof ApiKeyListSchema>;
export type ApiKeyCreated = Static<typeof ApiKeyCreatedSchema>;
export type MessageDto = Static<typeof MessageSchema>;
export type MessageList = Static<typeof MessageListSchema>;
export type WebhookEndpointDto = Static<typeof WebhookEndpointSchema>;
export type WebhookEndpointList = Static<typeof WebhookEndpointListSchema>;
export type WebhookEndpointCreated = Static<typeof WebhookEndpointCreatedSchema>;
export type DeliveryDto = Static<typeof DeliverySchema>;
export type DeliveryList = Static<typeof DeliveryListSchema>;
export type DeliveryDetail = Static<typeof DeliveryDetailSchema>;
