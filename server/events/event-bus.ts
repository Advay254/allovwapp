import { EventEmitter } from 'node:events';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';

/** A small, id only notice. The dashboard reads the details through the normal API. */
export interface BusEvent {
  workspaceId: string;
  type: 'message' | 'chat' | 'status' | 'view_once' | 'session' | 'presence' | 'flow';
  data: Record<string, unknown>;
}

const CHANNEL = 'allov_events';
const MAX_NOTIFY_BYTES = 7000;

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

/** Delivers to listeners in this process only. */
export function deliverLocal(event: BusEvent): void {
  emitter.emit('event', event);
}

export function subscribe(listener: (event: BusEvent) => void): () => void {
  emitter.on('event', listener);
  return () => emitter.off('event', listener);
}

/**
 * Publishes an event. Listeners in this process hear it at once. When the API and the worker
 * run as separate processes the event also goes through Postgres NOTIFY so the API hears it.
 */
export function publish(ctx: AppContext, event: BusEvent): void {
  deliverLocal(event);
  if (ctx.config.role === 'all' || !ctx.database.isReady()) return;
  const text = JSON.stringify(event);
  if (Buffer.byteLength(text) > MAX_NOTIFY_BYTES) return;
  ctx.database.pool.query('select pg_notify($1, $2)', [CHANNEL, text]).catch((err: unknown) => {
    ctx.logger.warn({ err: describeError(err) }, 'Could not send an event notice');
  });
}

export const EVENT_CHANNEL = CHANNEL;
