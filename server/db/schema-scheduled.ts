import { integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { allov } from './schema.js';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const scheduledMessages = allov.table('scheduled_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  chatId: text('chat_id').notNull(),
  text: text('text').notNull(),
  runAt: time('run_at').notNull(),
  state: text('state').notNull().default('scheduled'),
  failure: text('failure'),
  /** Base64. Held only until the message is sent or cancelled. */
  fileData: text('file_data'),
  fileName: text('file_name'),
  mimetype: text('mimetype'),
  fileBytes: integer('file_bytes').notNull().default(0),
  messageId: uuid('message_id'),
  createdAt: time('created_at').notNull().defaultNow(),
});
