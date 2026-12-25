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
  'guest',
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
    avatarKey: text('avatar_key'),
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
// Core gateway (v1.1.0).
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
    automation: jsonb('automation').$type<Record<string, unknown>>().notNull().default({}),
    retriesAnswered: integer('retries_answered').notNull().default(0),
    retriesUnanswered: integer('retries_unanswered').notNull().default(0),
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
    expiresAt: timestamptz('expires_at'),
    createdByKey: uuid('created_by_key'),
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
    quotedProviderId: text('quoted_provider_id'),
    emoji: text('emoji'),
    sender: text('sender'),
    meta: jsonb('meta').$type<Record<string, unknown>>(),
    mediaInfo: jsonb('media_info').$type<Record<string, unknown>>(),
    mediaSize: integer('media_size'),
    /** Where a received file is kept in the bucket. Empty when it was not saved. */
    mediaKey: text('media_key'),
    /** Why a file was not kept, in plain words. Empty when nothing went wrong. */
    mediaNote: text('media_note'),
    /** The push name of the person who wrote a received message. */
    senderName: text('sender_name'),
    /** What a reply quoted, kept so it still shows after the original is gone. */
    quoted: jsonb('quoted').$type<{ sender: string | null; type: string; text: string | null }>(),
    simulate: boolean('simulate').notNull().default(true),
    idempotencyKey: text('idempotency_key'),
    idempotencyHash: text('idempotency_hash'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    sentAt: timestamptz('sent_at'),
    deliveredAt: timestamptz('delivered_at'),
    readAt: timestamptz('read_at'),
    editedAt: timestamptz('edited_at'),
    deletedAt: timestamptz('deleted_at'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('messages_workspace_created_idx').on(t.workspaceId, t.createdAt.desc()),
    index('messages_session_chat_idx').on(t.sessionId, t.chatId, t.createdAt.desc()),
    index('messages_media_key_idx')
      .on(t.workspaceId, t.createdAt)
      .where(sql`${t.mediaKey} IS NOT NULL`),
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
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'cascade' }),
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
    payload: jsonb('payload').$type<Record<string, unknown>>(),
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
    index('webhook_deliveries_due_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
    index('webhook_deliveries_workspace_idx').on(t.workspaceId, t.createdAt.desc()),
    index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt.desc()),
  ],
);

// ---------------------------------------------------------------------------------------------
// Platform (v1.2.0).
// ---------------------------------------------------------------------------------------------

export const workspaceSettings = allov.table('workspace_settings', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  secrets: jsonb('secrets').$type<Record<string, string>>().notNull().default({}),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const metricsHourly = allov.table(
  'metrics_hourly',
  {
    workspaceId: ownerColumn(),
    sessionId: uuid('session_id').notNull(),
    hour: timestamptz('hour').notNull(),
    sent: integer('sent').notNull().default(0),
    received: integer('received').notNull().default(0),
    delivered: integer('delivered').notNull().default(0),
    read: integer('read').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    webhooksOk: integer('webhooks_ok').notNull().default(0),
    webhooksFailed: integer('webhooks_failed').notNull().default(0),
    connectedSeconds: integer('connected_seconds').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.sessionId, t.hour] }),
    index('metrics_hourly_workspace_hour_idx').on(t.workspaceId, t.hour),
  ],
);

export const chats = allov.table(
  'chats',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    chatId: text('chat_id').notNull(),
    workspaceId: ownerColumn(),
    name: text('name'),
    isGroup: boolean('is_group').notNull().default(false),
    lastText: text('last_text'),
    lastType: text('last_type'),
    lastDirection: text('last_direction'),
    lastAt: timestamptz('last_at').notNull(),
    unread: integer('unread').notNull().default(0),
    /** For a group: how many members it has, and when its name and size were last read. */
    memberCount: integer('member_count'),
    infoCheckedAt: timestamptz('info_checked_at'),
    messageCount: integer('message_count').notNull().default(0),
    pausedUntil: timestamptz('paused_until'),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.chatId] }),
    index('chats_session_last_idx').on(t.sessionId, t.lastAt.desc()),
    index('chats_last_idx').on(t.lastAt),
  ],
);

export const sessionContacts = allov.table(
  'session_contacts',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    jid: text('jid').notNull(),
    workspaceId: ownerColumn(),
    name: text('name'),
    seenAt: timestamptz('seen_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.jid] }),
    index('session_contacts_seen_idx').on(t.seenAt),
  ],
);

/**
 * One row per person or group a session knows. canonical_id is the phone address when it is known
 * and the private LID address until then, so both addresses of one person end up in one row.
 */
export const contacts = allov.table(
  'contacts',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    canonicalId: text('canonical_id').notNull(),
    workspaceId: ownerColumn(),
    phone: text('phone'),
    lid: text('lid'),
    savedName: text('saved_name'),
    pushName: text('push_name'),
    groupSubject: text('group_subject'),
    groupMemberCount: integer('group_member_count'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.canonicalId] }),
    index('contacts_session_lid_idx').on(t.sessionId, t.lid),
    index('contacts_updated_idx').on(t.updatedAt),
  ],
);

export const resendStore = allov.table(
  'resend_store',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    providerMessageId: text('provider_message_id').notNull(),
    workspaceId: ownerColumn(),
    payload: text('payload').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.providerMessageId] }),
    index('resend_store_created_idx').on(t.createdAt),
  ],
);

export const statuses = allov.table(
  'statuses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    providerMessageId: text('provider_message_id').notNull(),
    senderJid: text('sender_jid').notNull(),
    senderName: text('sender_name'),
    type: text('type').notNull(),
    text: text('text'),
    mimetype: text('mimetype'),
    storageKey: text('storage_key'),
    failure: text('failure'),
    size: integer('size'),
    postedAt: timestamptz('posted_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('statuses_provider_id_idx').on(t.sessionId, t.providerMessageId),
    index('statuses_workspace_posted_idx').on(t.workspaceId, t.postedAt.desc()),
    index('statuses_expires_idx').on(t.expiresAt),
  ],
);

/** View once pictures, videos and voice notes, kept in the bucket until they expire. */
export const viewOnceCaptures = allov.table(
  'view_once_captures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    providerMessageId: text('provider_message_id').notNull(),
    chatId: text('chat_id').notNull(),
    senderJid: text('sender_jid').notNull(),
    senderName: text('sender_name'),
    kind: text('kind').notNull(),
    caption: text('caption'),
    mimetype: text('mimetype'),
    storageKey: text('storage_key'),
    /** Why the file was not saved, in plain words. Empty when it was saved. */
    failure: text('failure'),
    size: integer('size'),
    receivedAt: timestamptz('received_at').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('view_once_provider_id_idx').on(t.sessionId, t.providerMessageId),
    index('view_once_workspace_received_idx').on(t.workspaceId, t.receivedAt.desc()),
    index('view_once_expires_idx').on(t.expiresAt),
  ],
);

// ---------------------------------------------------------------------------------------------
// Flows (v1.3.0)
// ---------------------------------------------------------------------------------------------

export const flows = allov.table(
  'flows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** "all" listens on every session. "session" listens on sessionId only. */
    scope: text('scope').notNull().default('all'),
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    /** What the editor is working on. Never runs. */
    draft: jsonb('draft').$type<Record<string, unknown>>().notNull(),
    /** What runs. A frozen copy of the draft taken when the flow was published. */
    published: jsonb('published').$type<Record<string, unknown> | null>(),
    publishedAt: timestamptz('published_at'),
    version: integer('version').notNull().default(0),
    triggerType: text('trigger_type'),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    webhookTokenHash: text('webhook_token_hash'),
    archivedAt: timestamptz('archived_at'),
    createdBy: uuid('created_by'),
    /** The API key and source that last created or changed the flow, for example "key: Claude via MCP". */
    createdVia: text('created_via'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('flows_workspace_idx').on(t.workspaceId, t.archivedAt),
    index('flows_published_idx').on(t.workspaceId, t.triggerType),
  ],
);

export const flowExecutions = allov.table(
  'flow_executions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: ownerColumn(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    triggerLabel: text('trigger_label').notNull().default(''),
    sessionId: uuid('session_id'),
    startedAt: timestamptz('started_at').notNull(),
    finishedAt: timestamptz('finished_at'),
    durationMs: integer('duration_ms'),
    errorMessage: text('error_message'),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull(),
    runId: text('run_id'),
    /** For an error flow run: the run that failed and started it. */
    sourceRunId: text('source_run_id'),
  },
  (t) => [index('flow_executions_flow_idx').on(t.flowId, t.kind, t.startedAt.desc())],
);

/** Runs that are alive right now. A row exists only while the run does. */
export const flowRuns = allov.table(
  'flow_runs',
  {
    id: uuid('id').primaryKey(),
    workspaceId: ownerColumn(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    instanceId: text('instance_id').notNull(),
    startedAt: timestamptz('started_at').notNull(),
    deadlineAt: timestamptz('deadline_at').notNull(),
    heartbeatAt: timestamptz('heartbeat_at').notNull(),
    waitChatId: text('wait_chat_id'),
    waitNodeId: text('wait_node_id'),
    waitExpiresAt: timestamptz('wait_expires_at'),
  },
  (t) => [
    index('flow_runs_flow_idx').on(t.flowId),
    index('flow_runs_heartbeat_idx').on(t.heartbeatAt),
  ],
);

/** Triggers waiting to start. The unique key makes a repeated event start only one run. */
export const flowJobs = allov.table(
  'flow_jobs',
  {
    seq: integer('seq').primaryKey().generatedAlwaysAsIdentity(),
    workspaceId: ownerColumn(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    dedupeKey: text('dedupe_key').notNull(),
    sessionId: uuid('session_id'),
    chatKey: text('chat_key'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    claimedAt: timestamptz('claimed_at'),
    claimedBy: text('claimed_by'),
  },
  (t) => [
    uniqueIndex('flow_jobs_dedupe_idx').on(t.flowId, t.dedupeKey),
    index('flow_jobs_claim_idx').on(t.claimedAt, t.seq),
  ],
);

export const flowMemory = allov.table(
  'flow_memory',
  {
    workspaceId: ownerColumn(),
    /** "chat:<sessionId>:<chatId>", "session:<sessionId>" or "workspace". */
    owner: text('owner').notNull(),
    /** The flow id, or "*" when the value is shared between flows. */
    namespace: text('namespace').notNull(),
    key: text('key').notNull(),
    value: jsonb('value').$type<unknown>().notNull(),
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'cascade' }),
    flowId: uuid('flow_id').references(() => flows.id, { onDelete: 'cascade' }),
    expiresAt: timestamptz('expires_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.owner, t.namespace, t.key] }),
    index('flow_memory_expires_idx').on(t.expiresAt),
  ],
);

export const flowMetricsHourly = allov.table(
  'flow_metrics_hourly',
  {
    workspaceId: ownerColumn(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    hour: timestamptz('hour').notNull(),
    started: integer('started').notNull().default(0),
    succeeded: integer('succeeded').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    timedOut: integer('timed_out').notNull().default(0),
    reportsSent: integer('reports_sent').notNull().default(0),
    reportsFailed: integer('reports_failed').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.flowId, t.hour] }),
    index('flow_metrics_workspace_hour_idx').on(t.workspaceId, t.hour),
  ],
);
