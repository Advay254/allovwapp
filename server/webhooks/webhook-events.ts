import { randomUUID } from 'node:crypto';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { WebhookEventType } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { webhookDeliveries, webhookEndpoints } from '../db/schema.js';
import { wake } from '../lib/wake.js';

/**
 * Persists an event for every active endpoint that listens for it, then wakes the delivery loop.
 * The event is stored first. Sending happens later and can be retried or replayed, so a slow or
 * broken receiver never loses an event. Returns how many deliveries were created.
 */
export async function enqueueWebhookEvent(
  db: Executor,
  workspaceId: string,
  type: WebhookEventType,
  data: Record<string, unknown>,
): Promise<number> {
  const endpoints = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.workspaceId, workspaceId),
        eq(webhookEndpoints.active, true),
        sql`${type} = any(${webhookEndpoints.eventTypes})`,
        typeof data['sessionId'] === 'string'
          ? or(
              isNull(webhookEndpoints.sessionId),
              eq(webhookEndpoints.sessionId, data['sessionId']),
            )
          : isNull(webhookEndpoints.sessionId),
      ),
    );
  if (endpoints.length === 0) return 0;
  const eventId = randomUUID();
  const payload = { id: eventId, type, createdAt: new Date().toISOString(), data };
  await db.insert(webhookDeliveries).values(
    endpoints.map((endpoint) => ({
      workspaceId,
      endpointId: endpoint.id,
      eventId,
      eventType: type,
      payload,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(),
    })),
  );
  wake('webhooks');
  return endpoints.length;
}
