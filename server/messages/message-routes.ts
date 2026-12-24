import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  IDEMPOTENCY_HEADER,
  IdParamsSchema,
  MediaLinkSchema,
  MessageListQuerySchema,
  MessageListSchema,
  MessageSchema,
  SendMessageBodySchema,
  UploadQuerySchema,
} from '@allov/shared';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import type { MessageDto } from '@allov/shared';
import { parseRecipient } from '../lib/phone.js';
import { publish } from '../events/event-bus.js';
import { normalizeMimetype } from './message-media.js';
import { CEILING_BYTES, largestFileBytes, tooLargeError } from '../media/media-limit.js';
import { registerScheduledRoutes } from './scheduled.js';
import { uploadStore } from './message-uploads.js';
import { getMessage, getMessageRow, listMessages } from './message-store.js';
import { fileNameOf, hasFile } from './message-media-serve.js';
import { mediaLink } from '../media/media-link.js';
import { parseIdempotencyKey, queueMessage } from './message-service.js';
import { getSettings } from '../settings/settings-store.js';
import { enforce, limiter } from '../http/rate-limit.js';

/** Tells open dashboards a message was queued, so the bubble shows before it is sent. */
function announceQueued(ctx: AppContext, workspaceId: string, message: MessageDto): void {
  publish(ctx, {
    workspaceId,
    type: 'message',
    data: {
      sessionId: message.sessionId,
      chatId: message.chatId,
      messageId: message.id,
      status: message.status,
    },
  });
}

export function recipientOrThrow(raw: string) {
  const recipient = parseRecipient(raw);
  if (!recipient) {
    throw new AppError('invalid_phone_number', {
      message:
        'The recipient must be a phone number in digits with the country code, or a group address.',
    });
  }
  return recipient;
}

export function registerMessageRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  // The database connects in the background, so it is read when a request arrives.
  const dbOf = () => ctx.database.db;
  registerScheduledRoutes(app, ctx);

  r.post(
    '/sessions/:id/messages',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: SendMessageBodySchema,
        response: { 200: MessageSchema, 202: MessageSchema },
      },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const body = request.body;
      const settings = await getSettings(ctx).forWorkspace(principal.workspaceId);
      enforce(
        reply,
        limiter.hit(`send:${request.params.id}`, settings.security.sessionSendPerMinute),
      );
      const result = await queueMessage(dbOf(), {
        workspaceId: principal.workspaceId,
        sessionId: request.params.id,
        to: recipientOrThrow(body.to),
        type: body.type ?? 'text',
        text: body.text,
        caption: body.caption,
        url: body.url,
        fileName: body.fileName,
        latitude: body.latitude,
        longitude: body.longitude,
        placeName: body.placeName,
        address: body.address,
        contact: body.contact,
        replyTo: body.replyTo,
        sourceMessageId: body.sourceMessageId,
        stickerPack: body.stickerPack,
        stickerAuthor: body.stickerAuthor,
        simulate: body.simulate,
        idempotencyKey: parseIdempotencyKey(request.headers[IDEMPOTENCY_HEADER.toLowerCase()]),
        maxMediaBytes: await largestFileBytes(ctx, principal.workspaceId),
        rules: settings.messaging,
      });
      if (!result.replay) announceQueued(ctx, principal.workspaceId, result.message);
      if (result.replay) {
        reply.header('Idempotent-Replay', 'true');
        return reply.status(200).send(result.message);
      }
      return reply.status(202).send(result.message);
    },
  );

  // A file sent as the raw body. The Content-Type header is the file type. This avoids a
  // multipart library: the options go in the query string.
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      '*',
      { parseAs: 'buffer', bodyLimit: CEILING_BYTES },
      (_request, body, done) => done(null, body),
    );
    const upload = scope.withTypeProvider<TypeBoxTypeProvider>();
    upload.post(
      '/sessions/:id/messages/upload',
      {
        // The setting is checked from the declared length, after sign in and before the body is read.
        onRequest: [
          guard,
          async (request) => {
            const principal = requirePrincipal(request);
            const limit = await largestFileBytes(ctx, principal.workspaceId);
            if (Number(request.headers['content-length'] ?? 0) > limit) throw tooLargeError(limit);
          },
        ],
        bodyLimit: CEILING_BYTES,
        schema: {
          params: IdParamsSchema,
          querystring: UploadQuerySchema,
          response: { 200: MessageSchema, 202: MessageSchema },
        },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        authorize(principal, 'messages:send', true);
        const data = request.body;
        if (!Buffer.isBuffer(data)) {
          throw new AppError('validation_failed', {
            message: 'Send the file as the request body.',
          });
        }
        const query = request.query;
        const settings = await getSettings(ctx).forWorkspace(principal.workspaceId);
        enforce(
          reply,
          limiter.hit(`send:${request.params.id}`, settings.security.sessionSendPerMinute),
        );
        const result = await queueMessage(dbOf(), {
          workspaceId: principal.workspaceId,
          sessionId: request.params.id,
          to: recipientOrThrow(query.to),
          type: query.type,
          caption: query.caption,
          fileName: query.fileName,
          replyTo: query.replyTo,
          stickerPack: query.stickerPack,
          stickerAuthor: query.stickerAuthor,
          simulate: query.simulate,
          rules: settings.messaging,
          upload: { data, mimetype: normalizeMimetype(request.headers['content-type']) },
          uploads: uploadStore(ctx, principal.workspaceId, request.params.id),
          idempotencyKey: parseIdempotencyKey(request.headers[IDEMPOTENCY_HEADER.toLowerCase()]),
          maxMediaBytes: await largestFileBytes(ctx, principal.workspaceId),
        });
        if (!result.replay) announceQueued(ctx, principal.workspaceId, result.message);
        if (result.replay) {
          reply.header('Idempotent-Replay', 'true');
          return reply.status(200).send(result.message);
        }
        return reply.status(202).send(result.message);
      },
    );
  });

  r.get(
    '/messages',
    {
      onRequest: guard,
      schema: { querystring: MessageListQuerySchema, response: { 200: MessageListSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const q = request.query;
      return listMessages(dbOf(), principal.workspaceId, {
        sessionId: q.sessionId,
        direction: q.direction,
        status: q.status,
        chat: q.chat,
        before: q.before,
        limit: q.limit ?? 50,
      });
    },
  );

  r.get(
    '/messages/:id',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: MessageSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      return getMessage(dbOf(), principal.workspaceId, request.params.id);
    },
  );

  r.post(
    '/messages/:id/media-link',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: MediaLinkSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const row = await getMessageRow(dbOf(), principal.workspaceId, request.params.id);
      if (!hasFile(row)) throw new AppError('media_unavailable');
      reply.header('cache-control', 'no-store');
      return {
        ...mediaLink(ctx.config, row.id),
        fileName: fileNameOf(row),
        mimetype: row.mediaMimetype,
        size: row.mediaSize,
      };
    },
  );
}
