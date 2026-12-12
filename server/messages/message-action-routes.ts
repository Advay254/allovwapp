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
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { phoneFromJid } from '../lib/phone.js';
import type { MediaInfo } from '../provider/provider-index.js';
import { getSessionRow } from '../sessions/session-service.js';
import { deleteMessage, editMessage, reactTo, readChat, setPresence } from './message-actions.js';
import { openInboundMedia } from './message-inbound-media.js';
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
      if (row.deletedAt) throw new AppError('media_unavailable');
      const info = (row.mediaInfo ?? {
        kind: row.type,
        mimetype: row.mediaMimetype,
      }) as unknown as MediaInfo;
      let stream: Readable | null = null;
      let status = 200;
      const headers: Record<string, string> = {};
      const range = typeof request.headers.range === 'string' ? request.headers.range : undefined;
      // The copy in storage comes first and supports ranges, which video players need.
      if (row.mediaKey) {
        const bucket = await bucketFor(ctx, principal.workspaceId);
        const stored = bucket ? await bucket.get(row.mediaKey, range).catch(() => null) : null;
        if (stored?.body) {
          stream = Readable.fromWeb(stored.body as never);
          status = stored.status === 206 ? 206 : 200;
          for (const name of ['content-length', 'content-range']) {
            const value = stored.headers.get(name);
            if (value) headers[name] = value;
          }
          headers['accept-ranges'] = 'bytes';
        }
      }
      if (!stream && row.mediaData) {
        stream = Readable.from(row.mediaData);
        headers['content-length'] = String(row.mediaData.length);
      }
      if (!stream) {
        if (!row.mediaInfo) throw new AppError('media_unavailable');
        stream = await openInboundMedia(row.sessionId, info);
        headers['accept-ranges'] = 'none';
      }
      const name = (row.mediaFilename ?? `file-${row.id}`)
        .replace(/[^A-Za-z0-9._-]/g, '_')
        .slice(0, 120);
      const inline =
        info.kind === 'image' ||
        info.kind === 'video' ||
        info.kind === 'audio' ||
        info.kind === 'sticker';
      return reply
        .status(status)
        .headers(headers)
        .header(
          'content-type',
          (info.mimetype ?? 'application/octet-stream').split(';')[0] ?? 'application/octet-stream',
        )
        .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff')
        .send(stream);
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
