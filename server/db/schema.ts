import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Every table lives in the allov schema so it never collides with another application. */
export const allov = pgSchema('allov');

export const workspaceRole = allov.enum('workspace_role', [
  'owner',
  'admin',
  'developer',
  'read_only',
]);

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const users = allov.table(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastLoginAt: timestamptz('last_login_at'),
    disabledAt: timestamptz('disabled_at'),
  },
  (t) => [check('users_username_lowercase', sql`${t.username} = lower(${t.username})`)],
);

export const workspaces = allov.table('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const workspaceMembers = allov.table(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: workspaceRole('role').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('workspace_members_user_idx').on(t.userId),
  ],
);

export const authSessions = allov.table(
  'auth_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    csrfSecret: text('csrf_secret').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    uniqueIndex('auth_sessions_token_hash_idx').on(t.tokenHash),
    index('auth_sessions_expires_at_idx').on(t.expiresAt),
    index('auth_sessions_user_idx').on(t.userId),
  ],
);

export const loginAttempts = allov.table('login_attempts', {
  key: text('key').primaryKey(),
  failures: integer('failures').notNull().default(0),
  windowStartedAt: timestamptz('window_started_at').notNull().defaultNow(),
  blockedUntil: timestamptz('blocked_until'),
});

export const auditLogs = allov.table(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    requestId: text('request_id'),
    ip: text('ip'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_workspace_created_idx').on(t.workspaceId, t.createdAt.desc()),
    index('audit_logs_created_idx').on(t.createdAt),
  ],
);

export const systemMeta = allov.table('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------------------------
// Core gateway (v1.1.0). Migration 0001_core_gateway.sql creates these tables.
// ---------------------------------------------------------------------------------------------

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

const ownerColumn = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' });

export const sessions = allov.table(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    name: text('name').notNull(),
    status: text('status').notNull().default('created'),
    desiredState: text('desired_state').notNull().default('stopped'),
    phoneNumber: text('phone_number'),
    linkedAt: timestamptz('linked_at'),
    lastConnectedAt: timestamptz('last_connected_at'),
    lastDisconnectedAt: timestamptz('last_disconnected_at'),
    lastCloseCode: integer('last_close_code'),
    lastError: text('last_error'),
    reconnectStreak: integer('reconnect_streak').notNull().default(0),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sessions_workspace_name_idx').on(t.workspaceId, sql`lower(${t.name})`),
    index('sessions_workspace_idx').on(t.workspaceId),
  ],
);

export const sessionCredentials = allov.table(
  'session_credentials',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    workspaceId: ownerColumn(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.key] }),
    index('session_credentials_session_idx').on(t.sessionId),
  ],
);

export const sessionLeases = allov.table(
  'session_leases',
  {
    sessionId: uuid('session_id')
      .primaryKey()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    workspaceId: ownerColumn(),
    ownerId: text('owner_id').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [index('session_leases_expires_idx').on(t.expiresAt)],
);

export const sessionChallenges = allov.table('session_challenges', {
  sessionId: uuid('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  workspaceId: ownerColumn(),
  method: text('method').notNull(),
  state: text('state').notNull(),
  payload: text('payload'),
  failureReason: text('failure_reason'),
  requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
  startedAt: timestamptz('started_at').notNull(),
  expiresAt: timestamptz('expires_at').notNull(),
  codeRequestedAt: timestamptz('code_requested_at'),
  attemptWindowStartedAt: timestamptz('attempt_window_started_at').notNull(),
  attemptsInWindow: integer('attempts_in_window').notNull().default(1),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const sessionEvents = allov.table(
  'session_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    workspaceId: ownerColumn(),
    at: timestamptz('at').notNull().defaultNow(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    closeCode: integer('close_code'),
    reason: text('reason'),
    socketUptimeSeconds: integer('socket_uptime_seconds'),
    instanceId: text('instance_id'),
  },
  (t) => [
    index('session_events_session_at_idx').on(t.sessionId, t.at.desc()),
    index('session_events_at_idx').on(t.at),
  ],
);

export const apiKeys = allov.table(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    secretHash: text('secret_hash').notNull(),
    scopes: text('scopes').array().notNull(),
    lastUsedAt: timestamptz('last_used_at'),
    revokedAt: timestamptz('revoked_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('api_keys_prefix_idx').on(t.prefix),
    index('api_keys_workspace_idx').on(t.workspaceId),
  ],
);

export const messages = allov.table(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    chatId: text('chat_id').notNull(),
    type: text('type').notNull(),
    text: text('text'),
    mediaRef: text('media_ref'),
    mediaData: bytea('media_data'),
    mediaMimetype: text('media_mimetype'),
    mediaFilename: text('media_filename'),
    providerMessageId: text('provider_message_id'),
    status: text('status').notNull(),
    error: text('error'),
    sendClass: text('send_class'),
    fingerprint: text('fingerprint'),
    idempotencyKey: text('idempotency_key'),
    idempotencyHash: text('idempotency_hash'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    sentAt: timestamptz('sent_at'),
    deliveredAt: timestamptz('delivered_at'),
    readAt: timestamptz('read_at'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('messages_session_created_idx').on(t.sessionId, t.createdAt.desc()),
    index('messages_workspace_created_idx').on(t.workspaceId, t.createdAt.desc()),
    index('messages_session_chat_idx').on(t.sessionId, t.chatId, t.createdAt.desc()),
    index('messages_queued_idx')
      .on(t.sessionId, t.createdAt)
      .where(sql`${t.status} = 'queued' AND ${t.direction} = 'outbound'`),
    uniqueIndex('messages_provider_id_idx')
      .on(t.sessionId, t.direction, t.providerMessageId)
      .where(sql`${t.providerMessageId} IS NOT NULL`),
    uniqueIndex('messages_idempotency_idx')
      .on(t.workspaceId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index('messages_created_idx').on(t.createdAt),
  ],
);

export const webhookEndpoints = allov.table(
  'webhook_endpoints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    eventTypes: text('event_types').array().notNull(),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [index('webhook_endpoints_workspace_idx').on(t.workspaceId)],
);

export const webhookDeliveries = allov.table(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamptz('next_attempt_at'),
    lastStatusCode: integer('last_status_code'),
    lastError: text('last_error'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    deliveredAt: timestamptz('delivered_at'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('webhook_deliveries_due_idx').on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
    index('webhook_deliveries_workspace_idx').on(t.workspaceId, t.createdAt.desc()),
    index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt.desc()),
  ],
);
