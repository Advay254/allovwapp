import { integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { allov } from './schema.js';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const statusSchedules = allov.table('status_schedules', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  type: text('type').notNull(),
  text: text('text').notNull(),
  background: text('background').notNull(),
  storageKey: text('storage_key'),
  mimetype: text('mimetype'),
  /** The next posting time. */
  runAt: time('run_at').notNull(),
  total: integer('total').notNull(),
  done: integer('done').notNull().default(0),
  state: text('state').notNull().default('scheduled'),
  failure: text('failure'),
  createdAt: time('created_at').notNull().defaultNow(),
});
