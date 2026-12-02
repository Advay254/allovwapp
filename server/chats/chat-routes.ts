import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  ChatListQuerySchema,
  ChatListSchema,
  MessageListSchema,
  ThreadQuerySchema,
} from '@allov/shared';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import type { AppContext } from '../lib/context.js';
import { listMessages } from '../messages/message-store.js';
import { getSessionRow } from '../sessions/session-service.js';
import { listChats } from './chat-store.js';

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
      return listMessages(ctx.database.db, principal.workspaceId, {
        sessionId: q.sessionId,
        exactChat: q.chatId,
        before: q.before,
        limit: q.limit ?? 40,
      });
    },
  );
}
