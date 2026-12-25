import { and, eq, sql } from 'drizzle-orm';
import {
  APP_VERSION,
  WEBHOOK_DELIVERY_ID_HEADER,
  WEBHOOK_EVENT_ID_HEADER,
  WEBHOOK_EVENT_TYPE_HEADER,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_SIGNATURE_HEADER,
} from '@allov/shared';
import { webhookDeliveries, webhookEndpoints } from '../db/schema.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import { getSettings } from '../settings/settings-store.js';
import type { AppContext } from '../lib/context.js';
import { aadWebhookSecret, type CryptoBox } from '../lib/crypto-box.js';
import { describeError } from '../lib/log.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { onWake } from '../lib/wake.js';
import { idleMs } from '../lib/idle.js';
import { nextRetryDelaySeconds, signWebhook } from './webhook-sign.js';

const TICK_MS = 2000;
const BATCH = 10;
const REQUEST_TIMEOUT_MS = 10_000;
const RESPONSE_LIMIT_BYTES = 64 * 1024;

interface Claimed {
  id: string;
  workspace_id: string;
  endpoint_id: string;
  event_id: string;
  event_type: string;
  payload: unknown;
  attempts: number;
}

/**
 * Sends stored events to their endpoints. A row is claimed by moving its next attempt time two
 * minutes ahead, inside a statement that skips rows other instances have locked, so two
 * instances never send the same event at once. Events are signed, retried with backoff and
 * given up after 8 attempts. They can be replayed by hand from the dashboard.
 */
export class WebhookDeliverer {
  private timer: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private running = false;
  private again = false;
  private stopping = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly box: CryptoBox,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run(), idleMs(this.ctx.config.role, TICK_MS, 30_000));
    this.unsubscribe = onWake('webhooks', () => setImmediate(() => void this.run()));
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    while (this.running) await new Promise((resolve) => setTimeout(resolve, 50));
  }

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
        const claimed = await this.claim();
        await Promise.all(claimed.map((row) => this.deliver(row)));
        if (claimed.length === BATCH) this.again = true;
      } while (this.again && !this.stopping);
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Webhook delivery loop failed');
    } finally {
      this.running = false;
    }
  }

  private async claim(): Promise<Claimed[]> {
    const result = await this.ctx.database.db.execute(sql`
      with due as (
        select id from allov.webhook_deliveries
        where status = 'pending' and next_attempt_at <= now()
        order by next_attempt_at
        limit ${BATCH}
        for update skip locked
      )
      update allov.webhook_deliveries d
      set next_attempt_at = now() + interval '2 minutes', updated_at = now()
      from due
      where d.id = due.id
      returning d.id, d.workspace_id, d.endpoint_id, d.event_id, d.event_type, d.payload, d.attempts
    `);
    return result.rows as unknown as Claimed[];
  }

  private async deliver(row: Claimed): Promise<void> {
    const db = this.ctx.database.db;
    const found = await db
      .select()
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.id, row.endpoint_id),
          eq(webhookEndpoints.workspaceId, row.workspace_id),
        ),
      )
      .limit(1);
    const endpoint = found[0];
    if (!endpoint || !endpoint.active) {
      await this.finish(row, {
        status: 'failed',
        attempts: row.attempts,
        error: 'The endpoint is turned off or was removed.',
      });
      return;
    }
    const body = JSON.stringify(row.payload);
    const attempts = row.attempts + 1;
    try {
      const secret = this.box.open(endpoint.secret, aadWebhookSecret(endpoint.id));
      const timestamp = Math.floor(Date.now() / 1000);
      const response = await guardedRequest(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `AllovWapp/${APP_VERSION}`,
          [WEBHOOK_SIGNATURE_HEADER]: signWebhook(secret, timestamp, body),
          [WEBHOOK_EVENT_ID_HEADER]: row.event_id,
          [WEBHOOK_EVENT_TYPE_HEADER]: row.event_type,
          [WEBHOOK_DELIVERY_ID_HEADER]: row.id,
        },
        body,
        timeoutMs: REQUEST_TIMEOUT_MS,
        maxBytes: RESPONSE_LIMIT_BYTES,
        requireHttps: this.ctx.config.secureCookies,
        maxRedirects: 0,
      });
      if (response.status >= 200 && response.status < 300) {
        await this.finish(row, { status: 'delivered', attempts, statusCode: response.status });
        return;
      }
      await this.retryOrGiveUp(
        row,
        attempts,
        response.status,
        `The receiver answered with status ${response.status}.`,
      );
    } catch (err) {
      const message =
        err instanceof GuardError ? err.message : 'The request could not be completed.';
      await this.retryOrGiveUp(row, attempts, null, message);
    }
  }

  private async retryOrGiveUp(
    row: Claimed,
    attempts: number,
    statusCode: number | null,
    error: string,
  ): Promise<void> {
    const delay = nextRetryDelaySeconds(attempts, WEBHOOK_MAX_ATTEMPTS);
    if (delay === null) {
      await this.finish(row, { status: 'failed', attempts, statusCode, error });
      return;
    }
    await this.ctx.database.db
      .update(webhookDeliveries)
      .set({
        attempts,
        lastStatusCode: statusCode,
        lastError: error,
        nextAttemptAt: new Date(Date.now() + delay * 1000),
        updatedAt: new Date(),
      })
      .where(eq(webhookDeliveries.id, row.id));
  }

  private async finish(
    row: Claimed,
    result: {
      status: 'delivered' | 'failed';
      attempts: number;
      statusCode?: number | null;
      error?: string;
    },
  ): Promise<void> {
    const settings = await getSettings(this.ctx).forWorkspace(row.workspace_id);
    const data = (row.payload as { data?: { sessionId?: unknown } } | null)?.data;
    const sessionId = typeof data?.sessionId === 'string' ? data.sessionId : null;
    getMetrics(this.ctx).add(
      row.workspace_id,
      sessionId,
      result.status === 'delivered' ? 'webhooksOk' : 'webhooksFailed',
    );
    await this.ctx.database.db
      .update(webhookDeliveries)
      .set({
        ...(result.status === 'delivered' && settings.retention.clearWebhookPayloadOnSuccess
          ? { payload: null }
          : {}),
        status: result.status,
        attempts: result.attempts,
        lastStatusCode: result.statusCode ?? null,
        lastError: result.status === 'delivered' ? null : (result.error ?? null),
        nextAttemptAt: null,
        deliveredAt: result.status === 'delivered' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(webhookDeliveries.id, row.id));
  }
}
