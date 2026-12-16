import { and, eq, inArray, sql } from 'drizzle-orm';
import { removeStoredMedia } from './message-media-store.js';
import { MAX_TEXT_LENGTH } from '@allov/shared';
import { messages } from '../db/schema.js';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import type { ProviderEvent } from '../provider/provider-index.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { keepsDeleted } from './message-deleted.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';

export async function applyReaction(
  ctx: AppContext,
  session: SessionRef,
  event: Extract<ProviderEvent, { kind: 'message.reaction' }>,
): Promise<void> {
  const db = ctx.database.db;
  const who = event.fromMe ? 'me' : (event.sender ?? event.chatId);
  const emoji = event.emoji;
  const rows = await db
    .update(messages)
    .set({
      meta: emoji
        ? sql`jsonb_set(coalesce(${messages.meta}, '{}'::jsonb), '{reactions}', coalesce(${messages.meta} -> 'reactions', '{}'::jsonb) || jsonb_build_object(${who}::text, ${emoji}::text), true)`
        : sql`case when ${messages.meta} ? 'reactions' then ${messages.meta} #- array['reactions', ${who}::text] else ${messages.meta} end`,
    })
    .where(
      and(
        eq(messages.sessionId, session.id),
        // Naming the direction lets the lookup use the provider id index.
        inArray(messages.direction, ['inbound', 'outbound']),
        eq(messages.providerMessageId, event.targetProviderId),
      ),
    )
    .returning({ id: messages.id });
  if (!rows[0]) return;
  publish(ctx, {
    workspaceId: session.workspaceId,
    type: 'message',
    data: { sessionId: session.id, chatId: event.chatId, messageId: rows[0].id },
  });
  await enqueueWebhookEvent(db, session.workspaceId, 'message.reaction', {
    sessionId: session.id,
    messageId: rows[0].id,
    providerMessageId: event.targetProviderId,
    chatId: event.chatId,
    from: event.fromMe ? null : event.sender,
    fromMe: event.fromMe,
    emoji: emoji === '' ? null : emoji,
  });
}

export async function applyEdit(
  ctx: AppContext,
  session: SessionRef,
  event: Extract<ProviderEvent, { kind: 'message.edited' }>,
): Promise<void> {
  const db = ctx.database.db;
  const rows = await db
    .update(messages)
    .set({ text: event.text.slice(0, MAX_TEXT_LENGTH), editedAt: new Date() })
    .where(
      and(
        eq(messages.sessionId, session.id),
        // Naming the direction lets the lookup use the provider id index.
        inArray(messages.direction, ['inbound', 'outbound']),
        eq(messages.providerMessageId, event.providerMessageId),
        sql`${messages.deletedAt} is null`,
      ),
    )
    .returning({ id: messages.id });
  if (!rows[0]) return;
  publish(ctx, {
    workspaceId: session.workspaceId,
    type: 'message',
    data: { sessionId: session.id, chatId: event.chatId, messageId: rows[0].id },
  });
  await enqueueWebhookEvent(db, session.workspaceId, 'message.edited', {
    sessionId: session.id,
    messageId: rows[0].id,
    providerMessageId: event.providerMessageId,
    chatId: event.chatId,
    text: event.text,
    fromMe: event.fromMe,
  });
}

export async function applyDelete(
  ctx: AppContext,
  session: SessionRef,
  event: Extract<ProviderEvent, { kind: 'message.deleted' }>,
): Promise<void> {
  const db = ctx.database.db;
  const target = and(
    eq(messages.sessionId, session.id),
    // Naming the direction lets the lookup use the provider id index.
    inArray(messages.direction, ['inbound', 'outbound']),
    eq(messages.providerMessageId, event.providerMessageId),
  );
  const keep = await keepsDeleted(ctx, session.workspaceId, session.id);
  const stored = await db.select({ key: messages.mediaKey }).from(messages).where(target);
  const rows = await db
    .update(messages)
    .set(
      keep
        ? { deletedAt: new Date() }
        : { deletedAt: new Date(), text: null, mediaInfo: null, mediaData: null, mediaKey: null },
    )
    .where(and(target, sql`${messages.deletedAt} is null`))
    .returning({ id: messages.id, text: messages.text, hasMedia: messages.mediaKey });
  if (!rows[0]) return;
  // Kept files stay in the bucket and expire with the message under the normal retention.
  if (!keep) {
    await removeStoredMedia(
      ctx,
      session.workspaceId,
      stored.map((row) => row.key),
    );
  }
  publish(ctx, {
    workspaceId: session.workspaceId,
    type: 'message',
    data: { sessionId: session.id, chatId: event.chatId, messageId: rows[0].id },
  });
  await enqueueWebhookEvent(db, session.workspaceId, 'message.deleted', {
    sessionId: session.id,
    messageId: rows[0].id,
    providerMessageId: event.providerMessageId,
    chatId: event.chatId,
    fromMe: event.fromMe,
    deleted: true,
    kept: keep,
    text: keep ? (rows[0].text ?? null) : null,
    hasMedia: keep && rows[0].hasMedia !== null,
  });
}
