import type { FastifyInstance } from 'fastify';
import { withPeople } from './chat-thread.js';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  ChatListQuerySchema,
  ChatListSchema,
  ChatPauseBodySchema,
  OkSchema,
  MessageListSchema,
  ThreadQuerySchema,
} from '@allov/shared';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { listMessages } from '../messages/message-store.js';
import { getSessionRow } from '../sessions/session-service.js';
import { listChats, pauseChat, resumeChat } from './chat-store.js';

export function registerChatRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/chats',
    {
      onRequest: guard,
      schema: { querystring: ChatListQuerySchema, response: { 200: ChatListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const q = request.query;
      await getSessionRow(ctx.database.db, principal.workspaceId, q.sessionId);
      return listChats(ctx.database.db, principal.workspaceId, {
        sessionId: q.sessionId,
        q: q.q,
        before: q.before,
        limit: q.limit ?? 30,
      });
    },
  );

  r.post(
    '/chats/pause',
    {
      onRequest: guard,
      schema: { body: ChatPauseBodySchema, response: { 200: OkSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const { sessionId, chatId, paused } = request.body;
      await getSessionRow(ctx.database.db, principal.workspaceId, sessionId);
      if (paused) {
        const until = new Date(Date.now() + 60 * 60 * 1000);
        await pauseChat(
          ctx.database.db,
          { workspaceId: principal.workspaceId, sessionId, chatId },
          until,
        );
      } else await resumeChat(ctx.database.db, sessionId, chatId);
      return { ok: true };
    },
  );

  r.get(
    '/chats/messages',
    {
      onRequest: guard,
      schema: { querystring: ThreadQuerySchema, response: { 200: MessageListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const q = request.query;
      await getSessionRow(ctx.database.db, principal.workspaceId, q.sessionId);
      const page = await listMessages(ctx.database.db, principal.workspaceId, {
        sessionId: q.sessionId,
        exactChat: q.chatId,
        before: q.before,
        limit: q.limit ?? 40,
      });
      return withPeople(ctx.database.db, q.sessionId, page);
    },
  );
}
