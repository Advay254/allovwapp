import { handleToolCommand } from '../tools/tool-commands.js';
import { saveInboundMedia } from './message-media-store.js';
import { refreshGroupInfo, setGroupInfo } from '../chats/chat-groups.js';
import { canonicalFor } from '../chats/chat-store.js';
import { MAX_TEXT_LENGTH } from '@allov/shared';
import { messages } from '../db/schema.js';
import { Batcher } from '../automation/automation-batcher.js';
import { touchChat } from '../chats/chat-store.js';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { isGroupJid } from '../lib/phone.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import type {
  InboundMessage,
  ProviderConnection,
  ProviderEvent,
} from '../provider/provider-index.js';
import { getAutomation } from '../sessions/session-automation.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { notifyMessage } from '../flows/flow-index.js';
import { applyDelete, applyEdit, applyReaction } from './message-inbound-edits.js';
import { call, contact, contacts, statusPosted } from './message-inbound-extras.js';
import { handleOwnerMessage } from '../automation/automation-owner.js';
import { captureQuotedViewOnce, captureViewOnce } from '../view-once/view-once-service.js';
import { RetryCounter } from './message-retries.js';
import { StatusTracker } from './message-status.js';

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
  private readonly retryCounter: RetryCounter;

  constructor(private readonly ctx: AppContext) {
    this.statuses = new StatusTracker(ctx);
    this.retryCounter = new RetryCounter(ctx);
  }

  async handle(
    session: SessionRef,
    event: ProviderEvent,
    conn: ProviderConnection | null,
  ): Promise<void> {
    try {
      switch (event.kind) {
        case 'group.updated':
          return await setGroupInfo(this.ctx, session, event);
        case 'message.received':
          await this.resolveAddresses(session, event.message);
          if (event.message.fromMe) {
            await handleOwnerMessage(
              this.ctx,
              { batcher: this.batcher, store: (m, from) => this.store(session, m, 'sent', from) },
              session,
              event.message,
              conn,
            );
          } else await this.received(session, event.message, conn);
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
          this.retryCounter.count(session.id, event.answered);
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

  /** Learns address pairs and moves a private address to the phone address when it is known. */
  private async resolveAddresses(session: SessionRef, message: InboundMessage): Promise<void> {
    for (const pair of message.pairs ?? []) {
      await contacts(this.ctx, session, [
        { jid: pair.lid, lid: pair.lid, phoneJid: pair.phoneJid },
      ]);
    }
    const db = this.ctx.database.db;
    message.chatId = await canonicalFor(db, session.id, message.chatId);
    if (message.sender) message.sender = await canonicalFor(db, session.id, message.sender);
  }

  // Messages from other people ------------------------------------------------------------------

  private async received(
    session: SessionRef,
    message: InboundMessage,
    conn: ProviderConnection | null,
  ): Promise<void> {
    const db = this.ctx.database.db;
    const row = await this.store(session, message, 'delivered', message.sender);
    // A resent view once keeps its id, so capture before the duplicate check.
    if (message.viewOnceCapture) void captureViewOnce(this.ctx, session, conn, message);
    if (!row) return;
    void getAutomation(db, session.id).then((a) =>
      a.tools?.others ? handleToolCommand(this.ctx, session, conn, a, message) : undefined,
    );
    const metrics = getMetrics(this.ctx);
    metrics.add(session.workspaceId, session.id, 'received');
    void captureQuotedViewOnce(this.ctx, session, conn, message);
    if (!message.viewOnceCapture && message.media)
      void saveInboundMedia(this.ctx, session, conn, message, row.id);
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
    if (isGroupJid(message.chatId)) void refreshGroupInfo(this.ctx, session, conn, message.chatId);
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
      notifyMessage(this.ctx, workspaceId, data);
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
        quoted: message.quoted ?? null,
        senderName: message.fromMe ? null : message.senderName,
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

  async flushRetries(): Promise<void> {
    await this.retryCounter.flush();
  }
}
