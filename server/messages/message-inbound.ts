import { and, eq, inArray } from 'drizzle-orm';
import { MAX_TEXT_LENGTH } from '@allov/shared';
import { messages } from '../db/schema.js';
import { Batcher } from '../automation/automation-batcher.js';
import { parseCommand, runCommand } from '../automation/automation-commands.js';
import { pauseChat, touchChat } from '../chats/chat-store.js';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { isGroupJid, phoneFromJid } from '../lib/phone.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import type {
  InboundMessage,
  ProviderConnection,
  ProviderEvent,
} from '../provider/provider-index.js';
import { getAutomation } from '../sessions/session-automation.js';
import { addRetryCounts } from '../sessions/session-service.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { applyDelete, applyEdit, applyReaction } from './message-inbound-edits.js';
import { call, contact, contacts, statusPosted } from './message-inbound-extras.js';
import { StatusTracker } from './message-status.js';

/** Our own send is echoed back by the library. This is how long an echo is given to be matched. */
const ECHO_GRACE_MS = 2500;

const pick = (min: number, max: number): number =>
  min + Math.floor(Math.random() * (max - min + 1));

/**
 * Everything WhatsApp tells us that is not about the connection: messages, reactions, edits,
 * deletions, statuses, typing, contacts and calls. Each piece is stored, announced to the
 * dashboard and, where it makes sense, queued as a webhook event.
 */
export class InboundProcessor {
  readonly batcher = new Batcher();
  readonly statuses: StatusTracker;
  private readonly retries = new Map<string, { answered: number; unanswered: number }>();
  private retryTimer: NodeJS.Timeout | null = null;

  constructor(private readonly ctx: AppContext) {
    this.statuses = new StatusTracker(ctx);
  }

  async handle(
    session: SessionRef,
    event: ProviderEvent,
    conn: ProviderConnection | null,
  ): Promise<void> {
    try {
      switch (event.kind) {
        case 'message.received':
          if (event.message.fromMe) await this.fromOwner(session, event.message, conn);
          else await this.received(session, event.message, conn);
          return;
        case 'message.status': {
          const { update } = event;
          if (!(await this.statuses.apply(session.id, update.providerMessageId, update.status))) {
            this.statuses.remember(session.id, update.providerMessageId, update.status);
          }
          return;
        }
        case 'message.reaction':
          return await applyReaction(this.ctx, session, event);
        case 'message.edited':
          return await applyEdit(this.ctx, session, event);
        case 'message.deleted':
          return await applyDelete(this.ctx, session, event);
        case 'status.posted':
          return await statusPosted(this.ctx, session, event, conn);
        case 'presence.update':
          publish(this.ctx, {
            workspaceId: session.workspaceId,
            type: 'presence',
            data: { sessionId: session.id, chatId: event.chatId, state: event.state },
          });
          return;
        case 'contacts.update':
          return await contacts(this.ctx, session, event.contacts);
        case 'call.offer':
          return await call(this.ctx, session, event, conn);
        case 'retry.request':
          this.countRetry(session, event.answered);
          return;
        default:
          return;
      }
    } catch (err) {
      this.ctx.logger.warn(
        { err: describeError(err), sessionId: session.id, kind: event.kind },
        'Could not handle an event',
      );
    }
  }

  // Messages from other people ------------------------------------------------------------------

  private async received(
    session: SessionRef,
    message: InboundMessage,
    conn: ProviderConnection | null,
  ): Promise<void> {
    const db = this.ctx.database.db;
    const row = await this.store(session, message, 'delivered', message.sender);
    if (!row) return;
    const metrics = getMetrics(this.ctx);
    metrics.add(session.workspaceId, session.id, 'received');
    const direct = !isGroupJid(message.chatId);
    const { pausedUntil } = await touchChat(db, {
      workspaceId: session.workspaceId,
      sessionId: session.id,
      chatId: message.chatId,
      name: direct ? message.senderName : null,
      text: message.text ?? (message.viewOnce ? null : `[${message.type}]`),
      type: message.type,
      direction: 'inbound',
      at: row.createdAt,
      unread: true,
    });
    if (message.sender)
      await contact(this.ctx, session, message.sender, direct ? message.senderName : null);
    publish(this.ctx, {
      workspaceId: session.workspaceId,
      type: 'message',
      data: { sessionId: session.id, chatId: message.chatId, messageId: row.id },
    });

    const automation = await getAutomation(db, session.id);
    if (conn && direct) void conn.watchPresence(message.chatId).catch(() => undefined);
    if (conn && automation.presence.readReceipts) {
      setTimeout(
        () => {
          void conn
            .markRead([
              {
                chatId: message.chatId,
                providerMessageId: message.providerMessageId,
                fromMe: false,
                sender: message.sender,
              },
            ])
            .catch(() => undefined);
        },
        pick(1200, 4000),
      ).unref();
    }

    const paused = pausedUntil !== null && pausedUntil.getTime() > Date.now();
    if (paused) return;
    const data = {
      sessionId: session.id,
      messageId: row.id,
      providerMessageId: message.providerMessageId,
      chatId: message.chatId,
      from: message.sender,
      fromName: message.senderName,
      type: message.type,
      text: row.text,
      quotedProviderId: message.quotedProviderId,
      meta: message.meta,
      media: message.media
        ? {
            mimetype: message.media.mimetype,
            size: message.media.size,
            fileName: message.media.fileName,
            seconds: message.media.seconds,
          }
        : null,
      timestamp: message.timestamp.toISOString(),
    };
    if (automation.batching.enabled && direct && message.type === 'text' && row.text) {
      this.batcher.add(
        `${session.id}|${message.chatId}`,
        {
          id: row.id,
          text: row.text,
          timestamp: data.timestamp,
          quotedId: message.quotedProviderId,
          payload: data,
        },
        {
          quietMs: automation.batching.quietSeconds * 1000,
          holdMs:
            Math.max(automation.batching.maxHoldSeconds, automation.batching.quietSeconds) * 1000,
        },
        (batched) => void this.emitReceived(session.workspaceId, batched),
      );
      return;
    }
    // Anything that is not part of a text run ends the run before it, so order is kept.
    this.batcher.flush(`${session.id}|${message.chatId}`);
    await this.emitReceived(session.workspaceId, data);
  }

  private async emitReceived(workspaceId: string, data: Record<string, unknown>): Promise<void> {
    try {
      await enqueueWebhookEvent(this.ctx.database.db, workspaceId, 'message.received', data);
    } catch (err) {
      this.ctx.logger.warn(
        { err: describeError(err) },
        'Could not queue the message.received event',
      );
    }
  }

  private async store(
    session: SessionRef,
    message: InboundMessage,
    status: 'delivered' | 'sent',
    sender: string | null,
  ) {
    const rows = await this.ctx.database.db
      .insert(messages)
      .values({
        workspaceId: session.workspaceId,
        sessionId: session.id,
        direction: message.fromMe ? 'outbound' : 'inbound',
        chatId: message.chatId,
        type: message.type,
        // A view once message keeps metadata only. There is no text and never a file.
        text: message.viewOnce ? null : (message.text?.slice(0, MAX_TEXT_LENGTH) ?? null),
        providerMessageId: message.providerMessageId,
        quotedProviderId: message.quotedProviderId,
        sender,
        meta: message.meta,
        mediaInfo: message.media ? (message.media as unknown as Record<string, unknown>) : null,
        mediaMimetype: message.media?.mimetype ?? null,
        mediaFilename: message.media?.fileName ?? null,
        mediaSize: message.media?.size ?? null,
        status,
        sentAt: message.fromMe ? message.timestamp : null,
        createdAt: new Date(Math.min(message.timestamp.getTime(), Date.now())),
      })
      .onConflictDoNothing()
      .returning();
    return rows[0] ?? null;
  }

  // Messages the owner wrote on the phone -------------------------------------------------------

  private async fromOwner(
    session: SessionRef,
    message: InboundMessage,
    conn: ProviderConnection | null,
  ): Promise<void> {
    // Wait for the echo of our own sends to be matched first.
    await new Promise((resolve) => setTimeout(resolve, ECHO_GRACE_MS));
    const db = this.ctx.database.db;
    const known = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, session.id),
          // Naming the direction lets the lookup use the provider id index.
          inArray(messages.direction, ['inbound', 'outbound']),
          eq(messages.providerMessageId, message.providerMessageId),
        ),
      )
      .limit(1);
    if (known[0]) return;
    const selfChat = Boolean(session.phone) && phoneFromJid(message.chatId) === session.phone;
    const automation = await getAutomation(db, session.id);

    if (selfChat && automation.selfCommands.enabled && message.text) {
      const command = parseCommand(message.text, automation.selfCommands.marker);
      if (command && conn) {
        const reply = await runCommand(db, session, automation, command, true);
        await conn.send({ to: message.chatId, type: 'text', text: reply });
        return;
      }
    }
    const row = await this.store(session, message, 'sent', session.phone);
    if (!row) return;
    getMetrics(this.ctx).add(session.workspaceId, session.id, 'sent');
    await touchChat(db, {
      workspaceId: session.workspaceId,
      sessionId: session.id,
      chatId: message.chatId,
      text: message.text ?? `[${message.type}]`,
      type: message.type,
      direction: 'outbound',
      at: row.createdAt,
      unread: false,
    });
    publish(this.ctx, {
      workspaceId: session.workspaceId,
      type: 'message',
      data: { sessionId: session.id, chatId: message.chatId, messageId: row.id },
    });
    if (automation.takeover.enabled && !selfChat && !isGroupJid(message.chatId)) {
      const until = new Date(Date.now() + automation.takeover.pauseMinutes * 60_000);
      await pauseChat(
        db,
        { workspaceId: session.workspaceId, sessionId: session.id, chatId: message.chatId },
        until,
      );
      this.batcher.discard(`${session.id}|${message.chatId}`);
      await enqueueWebhookEvent(db, session.workspaceId, 'session.automation', {
        sessionId: session.id,
        kind: 'takeover.started',
        chatId: message.chatId,
        until: until.toISOString(),
      });
      publish(this.ctx, {
        workspaceId: session.workspaceId,
        type: 'chat',
        data: { sessionId: session.id, chatId: message.chatId },
      });
    }
  }

  private countRetry(session: SessionRef, answered: boolean): void {
    const entry = this.retries.get(session.id) ?? { answered: 0, unanswered: 0 };
    if (answered) entry.answered += 1;
    else entry.unanswered += 1;
    this.retries.set(session.id, entry);
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flushRetries();
    }, 30_000);
    this.retryTimer.unref();
  }

  async flushRetries(): Promise<void> {
    const batch = [...this.retries.entries()];
    this.retries.clear();
    for (const [id, counts] of batch) {
      await addRetryCounts(this.ctx.database.db, id, counts).catch(() => undefined);
    }
  }
}
