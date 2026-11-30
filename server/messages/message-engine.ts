import { and, eq, inArray, sql } from 'drizzle-orm';
import type { MessageStatus } from '@allov/shared';
import { messages } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { onWake } from '../lib/wake.js';
import type {
  InboundMessage,
  ProviderConnection,
  SendInput,
} from '../provider/provider-index.js';
import type { SessionRef, SupervisorHooks } from '../sessions/session-supervisor.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { assertAllowedMimetype, downloadMedia } from './message-media.js';
import { QUEUE_ITEM_TTL_MS, randomGapMs, type SendClass } from './message-safety.js';

const TICK_MS = 1000;
const ERROR_MAX = 300;
const EARLY_MAX = 1000;
const EARLY_KEEP_MS = 2 * 60 * 1000;

type Row = typeof messages.$inferSelect;
type Reported = 'sent' | 'delivered' | 'read' | 'failed';

/** Statuses a message may move forward from, for each new status. */
const MAY_MOVE_FROM: Record<Reported, MessageStatus[]> = {
  sent: ['queued'],
  delivered: ['queued', 'sent'],
  read: ['queued', 'sent', 'delivered'],
  failed: ['queued', 'sent'],
};

class SendRefused extends Error {}

/**
 * Inbound messages and the paced sender. Inbound messages and delivery states arrive from the
 * sessions worker through the hooks. Queued messages are sent one at a time per session, spaced
 * like a person would send them.
 */
export class MessageEngine {
  private timer: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private running = false;
  private again = false;
  private stopping = false;
  private connectionOf: (sessionId: string) => ProviderConnection | null = () => null;
  private readonly busy = new Set<string>();
  private readonly pace = new Map<string, { lastAt: number; gaps: Map<string, number> }>();
  private readonly early = new Map<string, { status: Reported; at: number }>();

  constructor(private readonly ctx: AppContext) {}

  readonly hooks: SupervisorHooks = {
    onInbound: (session, message) => this.onInbound(session, message),
    onStatus: (session, update) => this.onStatus(session, update),
  };

  setConnectionSource(source: (sessionId: string) => ProviderConnection | null): void {
    this.connectionOf = source;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run(), TICK_MS);
    this.unsubscribe = onWake('messages', () => setImmediate(() => void this.run()));
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    while (this.running) await new Promise((resolve) => setTimeout(resolve, 50));
  }

  // Inbound -------------------------------------------------------------------------------------

  private async onInbound(session: SessionRef, message: InboundMessage): Promise<void> {
    const db = this.ctx.database.db;
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(messages)
        .values({
          workspaceId: session.workspaceId,
          sessionId: session.id,
          direction: 'inbound',
          chatId: message.chatId,
          type: message.type,
          // A view once message keeps metadata only. There is no text and never a file.
          text: message.viewOnce ? null : (message.text?.slice(0, 20_000) ?? null),
          providerMessageId: message.providerMessageId,
          status: 'delivered',
          createdAt: new Date(Math.min(message.timestamp.getTime(), Date.now())),
        })
        .onConflictDoNothing()
        .returning();
      const row = inserted[0];
      if (!row) return;
      await enqueueWebhookEvent(tx, session.workspaceId, 'message.received', {
        sessionId: session.id,
        messageId: row.id,
        providerMessageId: message.providerMessageId,
        chatId: message.chatId,
        from: message.sender,
        type: message.type,
        text: row.text,
        timestamp: message.timestamp.toISOString(),
      });
    });
  }

  // Delivery states -----------------------------------------------------------------------------

  private async onStatus(
    session: SessionRef,
    update: { providerMessageId: string; chatId: string; status: Reported },
  ): Promise<void> {
    const applied = await this.applyStatus(session.id, update.providerMessageId, update.status);
    if (!applied) {
      // The state can arrive before our own record of the send is saved. Keep it briefly.
      this.rememberEarly(session.id, update.providerMessageId, update.status);
    }
  }

  private rememberEarly(sessionId: string, providerId: string, status: Reported): void {
    const now = Date.now();
    for (const [key, value] of this.early) if (now - value.at > EARLY_KEEP_MS) this.early.delete(key);
    while (this.early.size >= EARLY_MAX) {
      const oldest = this.early.keys().next().value;
      if (oldest === undefined) break;
      this.early.delete(oldest);
    }
    this.early.set(`${sessionId}|${providerId}`, { status, at: now });
  }

  /** Moves a sent message forward. Returns false when no such message is stored yet. */
  private async applyStatus(sessionId: string, providerId: string, status: Reported): Promise<boolean> {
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
    if (!found[0]) return false;
    const now = new Date();
    const changed = await db
      .update(messages)
      .set({
        status,
        updatedAt: now,
        ...(status === 'sent' ? { sentAt: now } : {}),
        ...(status === 'delivered' ? { deliveredAt: now } : {}),
        ...(status === 'read' ? { readAt: now, deliveredAt: found[0].deliveredAt ?? now } : {}),
        ...(status === 'failed' ? { error: 'WhatsApp reported that the message failed.' } : {}),
      })
      .where(and(eq(messages.id, found[0].id), inArray(messages.status, MAY_MOVE_FROM[status])))
      .returning();
    if (changed[0]) await this.emitStatus(changed[0]);
    return true;
  }

  private async emitStatus(row: Row): Promise<void> {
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

  // Sending -------------------------------------------------------------------------------------

  private async run(): Promise<void> {
    if (this.stopping || !this.ctx.database.isReady()) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.failStale();
        await this.pass();
      } while (this.again && !this.stopping);
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Message sender failed');
    } finally {
      this.running = false;
    }
  }

  private async failStale(): Promise<void> {
    const db = this.ctx.database.db;
    const failed = await db
      .update(messages)
      .set({
        status: 'failed',
        error: 'The session was not connected in time, so the message was not sent.',
        mediaData: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(messages.direction, 'outbound'),
          eq(messages.status, 'queued'),
          sql`${messages.createdAt} < now() - make_interval(secs => ${QUEUE_ITEM_TTL_MS / 1000})`,
        ),
      )
      .returning();
    for (const row of failed) await this.emitStatus(row);
  }

  private async pass(): Promise<void> {
    const db = this.ctx.database.db;
    const waiting = await db
      .selectDistinct({ sessionId: messages.sessionId })
      .from(messages)
      .where(and(eq(messages.direction, 'outbound'), eq(messages.status, 'queued')))
      .limit(50);
    await Promise.all(waiting.map(({ sessionId }) => this.serve(sessionId)));
  }

  private async serve(sessionId: string): Promise<void> {
    if (this.busy.has(sessionId)) return;
    const conn = this.connectionOf(sessionId);
    if (!conn) return;
    const db = this.ctx.database.db;
    const next = await db
      .select()
      .from(messages)
      .where(
        and(eq(messages.sessionId, sessionId), eq(messages.direction, 'outbound'), eq(messages.status, 'queued')),
      )
      .orderBy(messages.createdAt)
      .limit(1);
    const row = next[0];
    if (!row) return;
    let pace = this.pace.get(sessionId);
    if (!pace) {
      pace = { lastAt: 0, gaps: new Map() };
      this.pace.set(sessionId, pace);
    }
    let gap = pace.gaps.get(row.id);
    if (gap === undefined) {
      gap = randomGapMs((row.sendClass as SendClass | null) ?? 'reply');
      pace.gaps.set(row.id, gap);
    }
    if (Date.now() - pace.lastAt < gap) return;

    this.busy.add(sessionId);
    try {
      const input = await this.buildInput(row);
      const result = await conn.send(input);
      pace.lastAt = Date.now();
      pace.gaps.delete(row.id);
      const now = new Date();
      const updated = await db
        .update(messages)
        .set({
          status: 'sent',
          providerMessageId: result.providerMessageId,
          sentAt: now,
          mediaData: null,
          error: null,
          updatedAt: now,
        })
        .where(and(eq(messages.id, row.id), eq(messages.status, 'queued')))
        .returning();
      if (updated[0]) await this.emitStatus(updated[0]);
      const early = this.early.get(`${sessionId}|${result.providerMessageId}`);
      if (early) {
        this.early.delete(`${sessionId}|${result.providerMessageId}`);
        await this.applyStatus(sessionId, result.providerMessageId, early.status);
      }
    } catch (err) {
      pace.lastAt = Date.now();
      pace.gaps.delete(row.id);
      const text = err instanceof SendRefused || (err as { name?: string }).name === 'AppError'
        ? (err as Error).message
        : describeError(err).message;
      const failed = await db
        .update(messages)
        .set({ status: 'failed', error: text.slice(0, ERROR_MAX), mediaData: null, updatedAt: new Date() })
        .where(and(eq(messages.id, row.id), eq(messages.status, 'queued')))
        .returning();
      if (failed[0]) await this.emitStatus(failed[0]);
    } finally {
      this.busy.delete(sessionId);
    }
  }

  private async buildInput(row: Row): Promise<SendInput> {
    const to = row.chatId;
    if (row.type === 'text') return { type: 'text', to, text: row.text ?? '' };
    if (row.type !== 'image' && row.type !== 'document' && row.type !== 'audio') {
      throw new SendRefused('This message type cannot be sent.');
    }
    let data = row.mediaData;
    let mimetype = row.mediaMimetype ?? '';
    if (!data) {
      if (!row.mediaRef) throw new SendRefused('The file for this message is missing.');
      const downloaded = await downloadMedia(row.mediaRef, this.ctx.config.maxMediaBytes);
      data = downloaded.data;
      mimetype = downloaded.mimetype;
    }
    assertAllowedMimetype(row.type, mimetype);
    if (row.type === 'image') return { type: 'image', to, data, mimetype, caption: row.text ?? '' };
    if (row.type === 'audio') return { type: 'audio', to, data, mimetype };
    return { type: 'document', to, data, mimetype, fileName: row.mediaFilename ?? 'file', caption: row.text ?? '' };
  }
}
