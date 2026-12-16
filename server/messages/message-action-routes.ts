import { bucketFor } from '../storage/storage-s3.js';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  CountSchema,
  EditBodySchema,
  IdParamsSchema,
  MessageParamsSchema,
  MessageSchema,
  OkSchema,
  PresenceBodySchema,
  ReactionBodySchema,
  ReadBodySchema,
} from '@allov/shared';
import { contactsPage } from '../chats/chat-store.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { largestFileBytes } from '../media/media-limit.js';
import { liveFile } from '../media/media-live.js';
import { serveLocal, serveStored } from '../media/media-serve.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { phoneFromJid } from '../lib/phone.js';
import type { MediaInfo } from '../provider/provider-index.js';
import { getSessionRow } from '../sessions/session-service.js';
import {
  deleteMessage,
  editMessage,
  reactTo,
  readChat,
  retryMessage,
  setPresence,
} from './message-actions.js';
import { getMessageRow } from './message-store.js';

function csvCell(value: string): string {
  // A leading = + - or @ would run as a formula in a spreadsheet, so it is defused.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function registerMessageActionRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.post(
    '/sessions/:id/messages/:messageId/reaction',
    {
      onRequest: guard,
      schema: {
        params: MessageParamsSchema,
        body: ReactionBodySchema,
        response: { 200: MessageSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      return reactTo(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.params.messageId,
        request.body.emoji,
      );
    },
  );

  r.post(
    '/sessions/:id/messages/:messageId/retry',
    { onRequest: guard, schema: { params: MessageParamsSchema, response: { 200: MessageSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      return retryMessage(ctx, principal.workspaceId, request.params.id, request.params.messageId);
    },
  );

  r.patch(
    '/sessions/:id/messages/:messageId',
    {
      onRequest: guard,
      schema: {
        params: MessageParamsSchema,
        body: EditBodySchema,
        response: { 200: MessageSchema },
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      return editMessage(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.params.messageId,
        request.body.text,
      );
    },
  );

  r.delete(
    '/sessions/:id/messages/:messageId',
    { onRequest: guard, schema: { params: MessageParamsSchema, response: { 200: MessageSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      return deleteMessage(ctx, principal.workspaceId, request.params.id, request.params.messageId);
    },
  );

  r.post(
    '/sessions/:id/read',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, body: ReadBodySchema, response: { 200: CountSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const result = await readChat(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.body.chatId,
      );
      return { ok: true, count: result.marked };
    },
  );

  r.post(
    '/sessions/:id/presence',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, body: PresenceBodySchema, response: { 200: OkSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      await setPresence(
        ctx,
        principal.workspaceId,
        request.params.id,
        request.body.to,
        request.body.state,
      );
      return { ok: true };
    },
  );

  // A received file, streamed from WhatsApp when asked for. Nothing is kept on the server.
  r.get(
    '/sessions/:id/messages/:messageId/media',
    { onRequest: guard, schema: { params: MessageParamsSchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const row = await getMessageRow(
        ctx.database.db,
        principal.workspaceId,
        request.params.messageId,
      );
      if (row.sessionId !== request.params.id) throw new AppError('not_found');
      if (row.deletedAt && !row.mediaKey) throw new AppError('media_unavailable');
      const info = (row.mediaInfo ?? {
        kind: row.type,
        mimetype: row.mediaMimetype,
      }) as unknown as MediaInfo;
      const range = typeof request.headers.range === 'string' ? request.headers.range : undefined;
      const name = (row.mediaFilename ?? `file-${row.id}`)
        .replace(/[^A-Za-z0-9._-]/g, '_')
        .slice(0, 120);
      const inline = ['image', 'video', 'audio', 'sticker'].includes(info.kind);
      const options = {
        mimetype: info.mimetype ?? row.mediaMimetype,
        range,
        disposition: `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      };
      // The copy in storage comes first.
      if (row.mediaKey) {
        const bucket = await bucketFor(ctx, principal.workspaceId);
        if (bucket && (await serveStored(reply, bucket, row.mediaKey, options))) return reply;
      }
      // Rows from before files left the database, until the move job has copied them.
      const legacy = row.mediaData;
      if (legacy) {
        await serveLocal(
          reply,
          {
            size: legacy.length,
            read: (start = 0, end = legacy.length - 1) =>
              Readable.from([legacy.subarray(start, end + 1)]),
          },
          options,
        );
        return reply;
      }
      if (!row.mediaInfo) throw new AppError('media_unavailable');
      const limit = await largestFileBytes(ctx, principal.workspaceId);
      const file = await liveFile(row.id, row.sessionId, info, limit).catch((err: unknown) => {
        if (err instanceof AppError) throw err;
        throw new AppError('media_unavailable');
      });
      await serveLocal(reply, file, options);
      return reply;
    },
  );

  // The people this session knows: saved name, WhatsApp name, number and id. Groups are left out.
  r.get(
    '/sessions/:id/contacts.csv',
    { onRequest: guard, schema: { params: IdParamsSchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const session = await getSessionRow(
        ctx.database.db,
        principal.workspaceId,
        request.params.id,
      );
      const db = ctx.database.db;
      async function* lines(): AsyncGenerator<string> {
        yield 'saved_name,whatsapp_name,number,number_status,id\r\n';
        let after = '';
        for (;;) {
          const page = await contactsPage(db, session.id, after, 1000);
          if (page.length === 0) return;
          for (const c of page) {
            const number = c.phone ?? phoneFromJid(c.canonicalId) ?? '';
            // A private address is never shown as a number. The status column says why it is empty.
            const status = number ? 'known' : 'hidden by WhatsApp';
            yield `${csvCell(c.savedName ?? '')},${csvCell(c.pushName ?? '')},${csvCell(number)},${csvCell(status)},${csvCell(c.canonicalId)}\r\n`;
          }
          after = page[page.length - 1]?.canonicalId ?? '';
          if (page.length < 1000) return;
        }
      }
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header(
          'content-disposition',
          `attachment; filename="contacts-${session.id.slice(0, 8)}.csv"`,
        )
        .header('cache-control', 'private, no-store')
        .send(Readable.from(lines()));
    },
  );
}
