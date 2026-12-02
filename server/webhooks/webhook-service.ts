import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { deleteInBatches } from '../lib/batch-delete.js';
import type {
  DeliveryDetail,
  DeliveryDto,
  WebhookEndpointDto,
  WebhookEventType,
} from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { webhookDeliveries, webhookEndpoints } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { aadWebhookSecret, type CryptoBox } from '../lib/crypto-box.js';
import { GuardError, assertPublicUrl } from '../lib/net-guard.js';
import { wake } from '../lib/wake.js';
import { newWebhookSecret } from './webhook-sign.js';

type EndpointRow = typeof webhookEndpoints.$inferSelect;
type DeliveryRow = typeof webhookDeliveries.$inferSelect;

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toEndpointDto(row: EndpointRow): WebhookEndpointDto {
  return {
    id: row.id,
    url: row.url,
    events: row.eventTypes,
    sessionId: row.sessionId,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDeliveryDto(row: DeliveryRow): DeliveryDto {
  return {
    id: row.id,
    endpointId: row.endpointId,
    eventId: row.eventId,
    eventType: row.eventType,
    status: row.status as DeliveryDto['status'],
    attempts: row.attempts,
    nextAttemptAt: iso(row.nextAttemptAt),
    lastStatusCode: row.lastStatusCode,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    deliveredAt: iso(row.deliveredAt),
  };
}

/** Refuses private and loopback addresses. HTTPS is required when the service itself uses HTTPS. */
export async function checkEndpointUrl(raw: string, requireHttps: boolean): Promise<string> {
  try {
    return (await assertPublicUrl(raw, requireHttps)).href;
  } catch (err) {
    if (err instanceof GuardError) throw new AppError('url_not_allowed', { message: err.message });
    throw err;
  }
}

/** Only the host goes into audit entries, because the path of a URL can hold a token. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unknown';
  }
}

export async function createEndpoint(
  db: Executor,
  box: CryptoBox,
  input: {
    workspaceId: string;
    userId: string | null;
    url: string;
    events: WebhookEventType[];
    sessionId?: string | undefined;
    requireHttps: boolean;
  },
): Promise<{ endpoint: WebhookEndpointDto; secret: string }> {
  const url = await checkEndpointUrl(input.url, input.requireHttps);
  const id = randomUUID();
  const secret = newWebhookSecret();
  const rows = await db
    .insert(webhookEndpoints)
    .values({
      id,
      workspaceId: input.workspaceId,
      url,
      secret: box.seal(secret, aadWebhookSecret(id)),
      eventTypes: [...new Set(input.events)],
      sessionId: input.sessionId ?? null,
      createdBy: input.userId,
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('The endpoint could not be created.');
  return { endpoint: toEndpointDto(row), secret };
}

export async function listEndpoints(
  db: Executor,
  workspaceId: string,
): Promise<WebhookEndpointDto[]> {
  const rows = await db
    .select()
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.workspaceId, workspaceId))
    .orderBy(desc(webhookEndpoints.createdAt))
    .limit(200);
  return rows.map(toEndpointDto);
}

async function getEndpointRow(db: Executor, workspaceId: string, id: string): Promise<EndpointRow> {
  const rows = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

export async function updateEndpoint(
  db: Executor,
  workspaceId: string,
  id: string,
  patch: { url?: string; events?: WebhookEventType[]; active?: boolean; sessionId?: string | null },
  requireHttps: boolean,
): Promise<WebhookEndpointDto> {
  await getEndpointRow(db, workspaceId, id);
  const url = patch.url !== undefined ? await checkEndpointUrl(patch.url, requireHttps) : undefined;
  const rows = await db
    .update(webhookEndpoints)
    .set({
      ...(url !== undefined ? { url } : {}),
      ...(patch.events ? { eventTypes: [...new Set(patch.events)] } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      ...(patch.sessionId !== undefined ? { sessionId: patch.sessionId } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)))
    .returning();
  if (!rows[0]) throw new AppError('not_found');
  return toEndpointDto(rows[0]);
}

export async function deleteEndpoint(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<string> {
  const row = await getEndpointRow(db, workspaceId, id);
  await db
    .delete(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)));
  return hostOf(row.url);
}

export async function listDeliveries(
  db: Executor,
  workspaceId: string,
  filter: { endpointId?: string; status?: string; limit: number },
): Promise<DeliveryDto[]> {
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.workspaceId, workspaceId),
        filter.endpointId ? eq(webhookDeliveries.endpointId, filter.endpointId) : undefined,
        filter.status ? eq(webhookDeliveries.status, filter.status) : undefined,
      ),
    )
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(filter.limit);
  return rows.map(toDeliveryDto);
}

export async function getDelivery(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<DeliveryDetail> {
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return { ...toDeliveryDto(rows[0]), payload: rows[0].payload };
}

/** Queues one real, signed event for one endpoint, so the receiver can be checked end to end. */
export async function queueTestDelivery(
  db: Executor,
  workspaceId: string,
  endpointId: string,
): Promise<DeliveryDto> {
  const endpoint = await getEndpointRow(db, workspaceId, endpointId);
  const eventId = randomUUID();
  const rows = await db
    .insert(webhookDeliveries)
    .values({
      workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType: 'webhook.test',
      payload: {
        id: eventId,
        type: 'webhook.test',
        createdAt: new Date().toISOString(),
        data: { message: 'This is a test event from AllovWapp.' },
      },
      status: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(),
    })
    .returning();
  wake('webhooks');
  if (!rows[0]) throw new Error('The test event could not be queued.');
  return toDeliveryDto(rows[0]);
}

/** Puts a delivery back in the queue, with a fresh attempt count. */
export async function replayDelivery(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<DeliveryDto> {
  const found = await db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.workspaceId, workspaceId)))
    .limit(1);
  const delivery = found[0];
  if (!delivery) throw new AppError('not_found');
  if (!delivery.payload) {
    throw new AppError('validation_failed', {
      message:
        'The payload of this event was cleared after it was delivered, so it cannot be replayed.',
    });
  }
  const endpoint = await getEndpointRow(db, workspaceId, delivery.endpointId);
  if (!endpoint.active) {
    throw new AppError('validation_failed', {
      message: 'Turn the endpoint on before you replay events to it.',
    });
  }
  const rows = await db
    .update(webhookDeliveries)
    .set({
      status: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(),
      lastError: null,
      lastStatusCode: null,
      deliveredAt: null,
      updatedAt: new Date(),
    })
    .where(eq(webhookDeliveries.id, id))
    .returning();
  wake('webhooks');
  return toDeliveryDto(rows[0] ?? delivery);
}

/** Removes the webhook events of one workspace that are older than the cutoff. */
export async function pruneDeliveries(
  db: Executor,
  workspaceId: string,
  cutoff: Date,
): Promise<number> {
  return deleteInBatches(
    db,
    'webhook_deliveries',
    sql`workspace_id = ${workspaceId} and created_at < ${cutoff}`,
  );
}
