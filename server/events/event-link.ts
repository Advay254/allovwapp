import pg from 'pg';
import { buildPoolConfig } from '../db/connection.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { EVENT_CHANNEL, deliverLocal, type BusEvent } from './event-bus.js';

const RETRY_MS = 5000;

/**
 * Only for the API when the worker runs as a separate process. It listens for notices from
 * Postgres and hands them to the live streams. With one process (the default) it does nothing.
 */
export function startEventLink(ctx: AppContext): { stop: () => Promise<void> } {
  if (ctx.config.role !== 'api') return { stop: async () => undefined };
  let client: pg.Client | null = null;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  const connect = async (): Promise<void> => {
    if (stopped) return;
    try {
      const next = new pg.Client({
        ...buildPoolConfig(ctx.config),
        application_name: 'allovwapp-events',
      });
      next.on('error', () => retry());
      next.on('end', () => retry());
      next.on('notification', (message) => {
        if (message.channel !== EVENT_CHANNEL || !message.payload) return;
        try {
          deliverLocal(JSON.parse(message.payload) as BusEvent);
        } catch {
          /* A notice that is not valid JSON is ignored. */
        }
      });
      await next.connect();
      await next.query(`LISTEN ${EVENT_CHANNEL}`);
      client = next;
    } catch (err) {
      ctx.logger.warn({ err: describeError(err) }, 'Live updates could not connect, retrying');
      retry();
    }
  };

  const retry = (): void => {
    if (stopped || timer) return;
    client?.removeAllListeners();
    client?.end().catch(() => undefined);
    client = null;
    timer = setTimeout(() => {
      timer = null;
      void connect();
    }, RETRY_MS);
    timer.unref();
  };

  ctx.database.onReady(connect);
  return {
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      client?.removeAllListeners();
      await client?.end().catch(() => undefined);
    },
  };
}
