import { and, eq, inArray } from 'drizzle-orm';
import type { MessageStatus } from '@allov/shared';
import { messages } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { publish } from '../events/event-bus.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import type { MessageRow } from './message-store.js';

export type Reported = 'sent' | 'delivered' | 'read' | 'failed';

const EARLY_MAX = 1000;
const EARLY_KEEP_MS = 2 * 60 * 1000;

/** Statuses a message may move forward from, for each new status. */
const MAY_MOVE_FROM: Record<Reported, MessageStatus[]> = {
  sent: ['queued'],
  delivered: ['queued', 'sent'],
  read: ['queued', 'sent', 'delivered'],
  failed: ['queued', 'sent'],
};

/** Moves sent messages forward and tells the webhooks and the dashboard about every change. */
export class StatusTracker {
  private readonly early = new Map<string, { status: Reported; at: number }>();

  constructor(private readonly ctx: AppContext) {}

  /** A delivery state can arrive before our own record of the send is saved. Keep it briefly. */
  remember(sessionId: string, providerId: string, status: Reported): void {
    const now = Date.now();
    for (const [key, value] of this.early)
      if (now - value.at > EARLY_KEEP_MS) this.early.delete(key);
    while (this.early.size >= EARLY_MAX) {
      const oldest = this.early.keys().next().value;
      if (oldest === undefined) break;
      this.early.delete(oldest);
    }
    this.early.set(`${sessionId}|${providerId}`, { status, at: now });
  }

  takeEarly(sessionId: string, providerId: string): Reported | null {
    const key = `${sessionId}|${providerId}`;
    const found = this.early.get(key);
    this.early.delete(key);
    return found?.status ?? null;
  }

  /** Returns false when no such message is stored yet. */
  async apply(sessionId: string, providerId: string, status: Reported): Promise<boolean> {
    const db = this.ctx.database.db;
    const found = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, sessionId),
          eq(messages.direction, 'outbound'),
          eq(messages.providerMessageId, providerId),
        ),
      )
      .limit(1);
    const row = found[0];
    if (!row) return false;
    const now = new Date();
    const changed = await db
      .update(messages)
      .set({
        status,
        updatedAt: now,
        ...(status === 'sent' ? { sentAt: now } : {}),
        ...(status === 'delivered' ? { deliveredAt: now } : {}),
        ...(status === 'read' ? { readAt: now, deliveredAt: row.deliveredAt ?? now } : {}),
        ...(status === 'failed' ? { error: 'WhatsApp reported that the message failed.' } : {}),
      })
      .where(and(eq(messages.id, row.id), inArray(messages.status, MAY_MOVE_FROM[status])))
      .returning();
    if (changed[0]) await this.announce(changed[0]);
    return true;
  }

  /** Writes the status event for webhooks, the live stream and the hourly counters. */
  async announce(row: MessageRow): Promise<void> {
    const metrics = getMetrics(this.ctx);
    if (row.status === 'delivered') metrics.add(row.workspaceId, row.sessionId, 'delivered');
    else if (row.status === 'read') metrics.add(row.workspaceId, row.sessionId, 'read');
    else if (row.status === 'failed') metrics.add(row.workspaceId, row.sessionId, 'failed');
    publish(this.ctx, {
      workspaceId: row.workspaceId,
      type: 'message',
      data: { sessionId: row.sessionId, chatId: row.chatId, messageId: row.id, status: row.status },
    });
    try {
      await enqueueWebhookEvent(this.ctx.database.db, row.workspaceId, 'message.status', {
        sessionId: row.sessionId,
        messageId: row.id,
        providerMessageId: row.providerMessageId,
        chatId: row.chatId,
        status: row.status,
        error: row.error,
      });
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Could not queue the message.status event');
    }
  }
}
