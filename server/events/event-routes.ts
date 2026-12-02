import type { FastifyInstance } from 'fastify';
import { authenticatePrincipal, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { subscribe } from './event-bus.js';

const HEARTBEAT_MS = 25_000;
const MAX_STREAMS_PER_WORKSPACE = 20;

const open = new Map<string, number>();

/**
 * One live stream of small notices for the dashboard (Server Sent Events). A notice only says
 * what changed. The page then reads the details through the normal API, which checks access.
 */
export function registerEventRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/events', { onRequest: authenticatePrincipal(ctx) }, (request, reply) => {
    const principal = requirePrincipal(request);
    const workspaceId = principal.workspaceId;
    if ((open.get(workspaceId) ?? 0) >= MAX_STREAMS_PER_WORKSPACE) {
      return reply
        .status(429)
        .send({ code: 'rate_limited', message: 'Too many live connections are open.' });
    }
    open.set(workspaceId, (open.get(workspaceId) ?? 0) + 1);
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    raw.write('retry: 3000\n\n');
    const unsubscribe = subscribe((event) => {
      if (event.workspaceId !== workspaceId) return;
      raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    });
    const beat = setInterval(() => raw.write(': keep-alive\n\n'), HEARTBEAT_MS);
    const done = (): void => {
      clearInterval(beat);
      unsubscribe();
      open.set(workspaceId, Math.max(0, (open.get(workspaceId) ?? 1) - 1));
    };
    raw.on('close', done);
    request.raw.on('error', done);
    return reply;
  });
}
