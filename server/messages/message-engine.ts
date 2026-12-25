import { and, eq, inArray, sql } from 'drizzle-orm';
import { largestFileBytes } from '../media/media-limit.js';
import { bucketFor } from '../storage/storage-s3.js';
import { dropPendingUpload, pendingUpload } from './message-uploads.js';
import type { Settings } from '@allov/shared';
import { messages, resendStore } from '../db/schema.js';
import { touchChat } from '../chats/chat-store.js';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { onWake } from '../lib/wake.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import type {
  MediaInfo,
  ProviderConnection,
  QuotedRef,
  SendInput,
} from '../provider/provider-index.js';
import { getAutomation } from '../sessions/session-automation.js';
import type { SessionRef, SupervisorHooks } from '../sessions/session-supervisor.js';
import { getSettings } from '../settings/settings-store.js';
import { idleMs } from '../lib/idle.js';
import { InboundProcessor } from './message-inbound.js';
import { recordingMs, typingMs } from './message-human.js';
import {
  downloadMedia,
  isMediaType,
  providerMimetype,
  assertStickerMimetype,
  type MediaSendType,
} from './message-media.js';
import { resolveMedia } from './message-media-detect.js';
import { saveOutboundMedia } from './message-media-store.js';
import { openInboundMedia, readStream } from './message-inbound-media.js';
import { DEFAULT_STICKER_META, makeSticker } from './message-sticker.js';
import { countSends, pacingFor, syncPacingState, waitFor, warmupDay } from './send-pacing.js';
import { getMessageRow, type MessageRow } from './message-store.js';

const BUSY_MS = 1000;
const QUIET_MS = 4000;
const SAMPLE_MS = 60_000;
const ERROR_MAX = 300;
/** A queued message that has not left after this long is failed, not sent late. */
const QUEUE_ITEM_TTL_MS = 30 * 60 * 1000;

class SendRefused extends Error {}

const between = (min: number, max: number): number => min + Math.random() * Math.max(0, max - min);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface ConnectionSource {
  getConnection(sessionId: string): ProviderConnection | null;
  connectedRefs(): SessionRef[];
}

/**
 * The sending side. Queued messages leave one at a time per session, spaced by the pace in the
 * settings, with typing or recording shown first. Everything that comes in is handled by the
 * inbound processor. The loop sleeps longer when nothing is queued and wakes at once when the API
 * queues a message in the same process.
 */
export class MessageEngine {
  readonly inbound: InboundProcessor;
  private timer: NodeJS.Timeout | null = null;
  private sampler: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private running = false;
  private staleCheckedAt = 0;
  private again = false;
  private stopping = false;
  private source: ConnectionSource = { getConnection: () => null, connectedRefs: () => [] };
  private readonly busy = new Set<string>();
  private readonly lastEnd = new Map<string, number>();
  private readonly gaps = new Map<string, number>();

  constructor(private readonly ctx: AppContext) {
    this.inbound = new InboundProcessor(ctx);
  }

  readonly hooks: SupervisorHooks = {
    onEvent: (session, event, conn) => this.inbound.handle(session, event, conn),
    onConnection: () => {
      this.wakeSoon();
    },
    resendFor: (session) => ({
      load: async (providerMessageId) => {
        const rows = await this.ctx.database.db
          .select({ payload: resendStore.payload })
          .from(resendStore)
          .where(
            and(
              eq(resendStore.sessionId, session.id),
              eq(resendStore.providerMessageId, providerMessageId),
            ),
          )
          .limit(1);
        return rows[0]?.payload ?? null;
      },
    }),
  };

  setConnectionSource(source: ConnectionSource): void {
    this.source = source;
  }

  start(): void {
    if (this.timer) return;
    this.unsubscribe = onWake('messages', () => this.wakeSoon());
    this.sampler = setInterval(() => void this.sample(), SAMPLE_MS);
    this.sampler.unref();
    this.schedule(BUSY_MS);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.sampler) clearInterval(this.sampler);
    this.timer = null;
    this.unsubscribe?.();
    this.inbound.batcher.flushAll();
    while (this.running || this.busy.size > 0) await sleep(50);
    await this.inbound.flushRetries();
    await getMetrics(this.ctx).flush();
  }

  private schedule(ms: number): void {
    if (this.stopping) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), ms);
    this.timer.unref();
  }

  private wakeSoon(): void {
    if (!this.stopping) setImmediate(() => void this.run());
  }

  /** Once a minute: count connected time, and keep sessions that should look online online. */
  private async sample(): Promise<void> {
    if (!this.ctx.database.isReady()) return;
    for (const ref of this.source.connectedRefs()) {
      getMetrics(this.ctx).add(ref.workspaceId, ref.id, 'connectedSeconds', SAMPLE_MS / 1000);
      try {
        const automation = await getAutomation(this.ctx.database.db, ref.id);
        if (automation.presence.alwaysOnline)
          await this.source.getConnection(ref.id)?.sendPresence(null, 'available');
      } catch {
        /* The next sample tries again. */
      }
    }
  }

  private async run(): Promise<void> {
    if (this.stopping || !this.ctx.database.isReady()) {
      this.schedule(QUIET_MS);
      return;
    }
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    let queued = 0;
    try {
      do {
        this.again = false;
        // The limit is 30 minutes, so checking once a minute is plenty.
        if (Date.now() - this.staleCheckedAt >= 60_000) {
          this.staleCheckedAt = Date.now();
          await this.failStale();
        }
        queued = await this.pass();
      } while (this.again && !this.stopping);
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Message sender failed');
    } finally {
      this.running = false;
      const quiet = idleMs(this.ctx.config.role, QUIET_MS, 30_000);
      this.schedule(queued > 0 || this.busy.size > 0 ? BUSY_MS : quiet);
    }
  }

  private async failStale(): Promise<void> {
    const failed = await this.ctx.database.db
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
          // A message waiting for a cap may wait up to two days.
          sql`(${messages.meta}->>'waiting' is null or ${messages.createdAt} < now() - interval '48 hours')`,
        ),
      )
      .returning();
    for (const row of failed) await this.inbound.statuses.announce(row);
  }

  /** Starts one send per waiting session. Returns how many sessions have queued messages. */
  private async pass(): Promise<number> {
    const waiting = await this.ctx.database.db
      .selectDistinct({ sessionId: messages.sessionId })
      .from(messages)
      .where(and(eq(messages.direction, 'outbound'), eq(messages.status, 'queued')))
      .limit(50);
    for (const { sessionId } of waiting) void this.serve(sessionId);
    return waiting.length;
  }

  private async serve(sessionId: string): Promise<void> {
    if (this.busy.has(sessionId) || this.stopping) return;
    const conn = this.source.getConnection(sessionId);
    if (!conn) return;
    this.busy.add(sessionId);
    try {
      const db = this.ctx.database.db;
      const next = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.sessionId, sessionId),
            eq(messages.direction, 'outbound'),
            eq(messages.status, 'queued'),
          ),
        )
        .orderBy(messages.createdAt)
        .limit(1);
      const row = next[0];
      if (!row) return;
      const rules = (await getSettings(this.ctx).forWorkspace(row.workspaceId)).messaging;
      const counts = await countSends(db, sessionId, rules.slowdownWindowMinutes);
      const pacing = pacingFor(rules, counts, await warmupDay(db, sessionId));
      await syncPacingState(db, row.workspaceId, sessionId, pacing, rules.slowdownWindowMinutes);
      const full = pacing.paused
        ? { window: 'paused' as const, retryMs: 30_000 }
        : waitFor(counts, pacing.caps);
      if (full) {
        // Kept, not dropped: the message waits for the next window and says so.
        await db
          .update(messages)
          .set({ meta: { ...(row.meta ?? {}), waiting: full.window } })
          .where(eq(messages.id, row.id));
        await sleep(Math.min(full.retryMs, 30_000));
        return;
      }
      if (row.meta && 'waiting' in row.meta) {
        const rest = Object.fromEntries(Object.entries(row.meta).filter(([k]) => k !== 'waiting'));
        await db.update(messages).set({ meta: rest }).where(eq(messages.id, row.id));
      }
      let gap = this.gaps.get(row.id);
      if (gap === undefined) {
        gap =
          pacing.gapFactor * between(rules.paceMinMs, Math.max(rules.paceMinMs, rules.paceMaxMs));
        this.gaps.set(row.id, gap);
      }
      const wait = gap - (Date.now() - (this.lastEnd.get(sessionId) ?? 0));
      if (wait > 0) await sleep(Math.min(wait, 10_000));
      if (this.stopping) return;
      await this.send(conn, row, rules);
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err), sessionId }, 'Send loop failed');
    } finally {
      this.busy.delete(sessionId);
      this.wakeSoon();
    }
  }

  private async send(
    conn: ProviderConnection,
    row: MessageRow,
    rules: Settings['messaging'],
  ): Promise<void> {
    const db = this.ctx.database.db;
    try {
      const input = await this.buildInput(row);
      const show = rules.humanLike.enabled && row.simulate;
      const lasts =
        show && input.type === 'text'
          ? typingMs(input.text, rules.humanLike)
          : show && input.type === 'voice'
            ? recordingMs(input.data, rules.humanLike)
            : 0;
      if (lasts > 0) {
        await conn
          .sendPresence(input.to, input.type === 'voice' ? 'recording' : 'composing')
          .catch(() => undefined);
        await sleep(lasts);
      }
      const result = await conn.send(input);
      if (lasts > 0) await conn.sendPresence(input.to, 'paused').catch(() => undefined);
      this.lastEnd.set(row.sessionId, Date.now());
      this.gaps.delete(row.id);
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
      dropPendingUpload(row.id);
      if (updated[0] && !row.mediaKey && 'data' in input && Buffer.isBuffer(input.data)) {
        void saveOutboundMedia(
          this.ctx,
          row.workspaceId,
          row.sessionId,
          row.id,
          input.data,
          'mimetype' in input && typeof input.mimetype === 'string'
            ? input.mimetype
            : (row.mediaMimetype ?? ''),
          row.mediaFilename,
        );
      }
      if (result.stored) {
        await db
          .insert(resendStore)
          .values({
            sessionId: row.sessionId,
            providerMessageId: result.providerMessageId,
            workspaceId: row.workspaceId,
            payload: result.stored,
          })
          .onConflictDoNothing();
      }
      getMetrics(this.ctx).add(row.workspaceId, row.sessionId, 'sent');
      await touchChat(db, {
        workspaceId: row.workspaceId,
        sessionId: row.sessionId,
        chatId: row.chatId,
        text: row.text ?? `[${row.type}]`,
        type: row.type,
        direction: 'outbound',
        at: now,
        unread: false,
      });
      publish(this.ctx, {
        workspaceId: row.workspaceId,
        type: 'chat',
        data: { sessionId: row.sessionId, chatId: row.chatId },
      });
      if (updated[0]) await this.inbound.statuses.announce(updated[0]);
      const early = this.inbound.statuses.takeEarly(row.sessionId, result.providerMessageId);
      if (early) await this.inbound.statuses.apply(row.sessionId, result.providerMessageId, early);
    } catch (err) {
      this.lastEnd.set(row.sessionId, Date.now());
      this.gaps.delete(row.id);
      const text =
        err instanceof SendRefused || (err as { name?: string }).name === 'AppError'
          ? (err as Error).message
          : describeError(err).message;
      const failed = await db
        .update(messages)
        .set({
          status: 'failed',
          error: text.slice(0, ERROR_MAX),
          mediaData: null,
          updatedAt: new Date(),
        })
        .where(and(eq(messages.id, row.id), eq(messages.status, 'queued')))
        .returning();
      dropPendingUpload(row.id);
      if (failed[0]) await this.inbound.statuses.announce(failed[0]);
    }
  }

  private async storedFile(row: MessageRow): Promise<Buffer> {
    const bucket = await bucketFor(this.ctx, row.workspaceId);
    const stored = bucket ? await bucket.get(row.mediaKey ?? '').catch(() => null) : null;
    if (!stored) throw new SendRefused('The file could not be read from storage.');
    return Buffer.from(await stored.arrayBuffer());
  }

  private async quoted(row: MessageRow): Promise<QuotedRef | undefined> {
    if (!row.quotedProviderId) return undefined;
    const found = await this.ctx.database.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, row.sessionId),
          // Naming the direction lets the lookup use the provider id index.
          inArray(messages.direction, ['inbound', 'outbound']),
          eq(messages.providerMessageId, row.quotedProviderId),
        ),
      )
      .limit(1);
    const target = found[0];
    if (!target) return undefined;
    return {
      providerMessageId: row.quotedProviderId,
      chatId: row.chatId,
      fromMe: target.direction === 'outbound',
      sender: target.sender,
      text: target.text,
    };
  }

  private async buildInput(row: MessageRow): Promise<SendInput> {
    const to = row.chatId;
    const quoted = await this.quoted(row);
    const base = quoted ? { to, quoted } : { to };
    if (row.type === 'text') {
      const mentions = Array.isArray(row.meta?.['mentions'])
        ? (row.meta['mentions'] as unknown[]).filter((m): m is string => typeof m === 'string')
        : [];
      return mentions.length > 0
        ? { ...base, type: 'text', text: row.text ?? '', mentions }
        : { ...base, type: 'text', text: row.text ?? '' };
    }
    if (row.type === 'location') {
      const meta = row.meta ?? {};
      return {
        ...base,
        type: 'location',
        latitude: Number(meta['latitude']),
        longitude: Number(meta['longitude']),
        name: String(meta['name'] ?? ''),
        address: String(meta['address'] ?? ''),
      };
    }
    if (row.type === 'contact') {
      const meta = row.meta ?? {};
      return {
        ...base,
        type: 'contact',
        name: String(meta['name'] ?? ''),
        phone: String(meta['phone'] ?? ''),
      };
    }
    if (
      row.type !== 'image' &&
      row.type !== 'video' &&
      row.type !== 'document' &&
      row.type !== 'audio' &&
      row.type !== 'voice' &&
      row.type !== 'sticker'
    ) {
      throw new SendRefused('This message type cannot be sent.');
    }
    let data = row.mediaKey ? await this.storedFile(row) : pendingUpload(row.id);
    // Rows queued by an earlier version still hold their file in the database.
    data ??= row.mediaData;
    let mimetype = row.mediaMimetype ?? '';
    if (!data) {
      if (row.mediaRef?.startsWith('upload:'))
        throw new SendRefused('The uploaded file is no longer available. Attach it again.');
      if (!row.mediaRef || !isMediaType(row.type))
        throw new SendRefused('The file for this message is missing.');
      if (row.mediaRef.startsWith('message:')) {
        const source = await getMessageRow(
          this.ctx.database.db,
          row.workspaceId,
          row.mediaRef.slice('message:'.length),
        );
        const info = source.mediaInfo as unknown as MediaInfo | null;
        if (!info || source.sessionId !== row.sessionId)
          throw new SendRefused('The picture to turn into a sticker is no longer available.');
        data = await readStream(
          await openInboundMedia(source.sessionId, info),
          await largestFileBytes(this.ctx, row.workspaceId),
        ).catch(() => {
          throw new SendRefused('The picture could not be fetched from WhatsApp.');
        });
        mimetype = (info.mimetype ?? 'image/jpeg').split(';')[0]?.trim() ?? 'image/jpeg';
        if (info.kind === 'image' && !mimetype.startsWith('image/')) mimetype = 'image/jpeg';
        if (info.kind === 'sticker') mimetype = 'image/webp';
      } else {
        const downloaded = await downloadMedia(
          row.mediaRef,
          await largestFileBytes(this.ctx, row.workspaceId),
        );
        data = downloaded.data;
        mimetype = downloaded.mimetype;
      }
    }
    if (!isMediaType(row.type)) throw new SendRefused('This message type cannot be sent.');
    let sendType: MediaSendType = row.type;
    if (sendType === 'sticker') {
      assertStickerMimetype(mimetype);
    } else {
      // A file fetched from an address is checked here, with the same rules as an upload.
      const resolved = resolveMedia(sendType, data, mimetype, row.mediaFilename);
      sendType = resolved.type;
      mimetype = resolved.mimetype;
    }
    const caption = row.text ?? '';
    switch (sendType) {
      case 'sticker': {
        const meta = (row.meta?.['sticker'] ?? {}) as { pack?: string; author?: string };
        const { tools } = await getSettings(this.ctx).forWorkspace(row.workspaceId);
        const webp = await makeSticker(
          data,
          mimetype,
          {
            pack: meta.pack ?? DEFAULT_STICKER_META.pack,
            author: meta.author ?? DEFAULT_STICKER_META.author,
          },
          tools,
        );
        return { ...base, type: 'sticker', data: webp };
      }
      case 'image':
        return { ...base, type: 'image', data, mimetype, caption };
      case 'video':
        return { ...base, type: 'video', data, mimetype, caption };
      case 'audio':
        return { ...base, type: 'audio', data, mimetype };
      case 'voice':
        return { ...base, type: 'voice', data, mimetype: providerMimetype('voice', mimetype) };
      default:
        return {
          ...base,
          type: 'document',
          data,
          mimetype,
          fileName: row.mediaFilename ?? 'file',
          caption,
        };
    }
  }
}
