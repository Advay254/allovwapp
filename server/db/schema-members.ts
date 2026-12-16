import { boolean, index, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { allov, flows, users, workspaces } from './schema.js';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

/** Extra account facts for members. A user without a row here has nothing special about them. */
export const memberAccounts = allov.table('member_accounts', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  passwordChangedAt: timestamptz('password_changed_at'),
});

/** The newest live run of each flow and the newest failure. One row per flow. */
export const flowLastRuns = allov.table(
  'flow_last_runs',
  {
    flowId: uuid('flow_id')
      .primaryKey()
      .references(() => flows.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    lastAt: timestamptz('last_at').notNull(),
    lastStatus: text('last_status').notNull(),
    lastMessage: text('last_message'),
    failedAt: timestamptz('failed_at'),
    failedMessage: text('failed_message'),
  },
  (t) => [index('flow_last_runs_workspace_idx').on(t.workspaceId, t.failedAt)],
);

/** An open editor says it is watching a flow. Any process may read this, so a separate worker sees it. */
export const flowWatchers = allov.table('flow_watchers', {
  flowId: uuid('flow_id')
    .primaryKey()
    .references(() => flows.id, { onDelete: 'cascade' }),
  until: timestamptz('until').notNull(),
});

/** Step states of runs that were watched. Short lived: removed by the hourly sweep. */
export const flowProgress = allov.table(
  'flow_progress',
  {
    runId: uuid('run_id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    state: text('state').notNull().default('running'),
    reason: text('reason'),
    steps: jsonb('steps').$type<Array<Record<string, unknown>>>().notNull().default([]),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [index('flow_progress_flow_idx').on(t.flowId, t.updatedAt)],
);

/** Temporary read-only viewers. The code is stored only as a hash. The guest is a user with the guest role. */
export const guestInvites = allov.table(
  'guest_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    codeHash: text('code_hash').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamptz('expires_at').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    lastSeenAt: timestamptz('last_seen_at'),
    revokedAt: timestamptz('revoked_at'),
  },
  (t) => [
    uniqueIndex('guest_invites_code_idx').on(t.codeHash),
    index('guest_invites_workspace_idx').on(t.workspaceId, t.expiresAt),
  ],
);
