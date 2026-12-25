import type { FastifyInstance, FastifyRequest } from 'fastify';
import { OkSchema } from '@allov/shared';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { authenticatePrincipal, requirePrincipal } from '../http/principal.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { bucketFor } from '../storage/storage-s3.js';
import {
  AVATAR_MAX_BYTES,
  avatarKeyOf,
  imageType,
  removeAvatar,
  saveAvatar,
} from './avatar-service.js';

/** Your own photo only. An API key has no profile. A guest may not change anything. */
export function registerAvatarRoutes(app: FastifyInstance, ctx: AppContext): void {
  const guard = authenticatePrincipal(ctx);
  const self = (request: FastifyRequest) => {
    const p = requirePrincipal(request);
    if (p.kind !== 'user' || !p.userId) throw new AppError('dashboard_only');
    return { userId: p.userId, workspaceId: p.workspaceId };
  };

  app.get('/profile/avatar', { onRequest: guard }, async (request, reply) => {
    // rule: any signed-in person, own photo
    const me = self(request);
    const key = await avatarKeyOf(ctx, me.userId);
    const bucket = key ? await bucketFor(ctx, me.workspaceId) : null;
    if (!key || !bucket) throw new AppError('not_found');
    const data = Buffer.from(await (await bucket.get(key)).arrayBuffer());
    const type = imageType(data);
    if (!type) throw new AppError('not_found');
    // The address carries a version, so a new photo is a new address.
    return reply.type(type.mimetype).header('cache-control', 'private, max-age=86400').send(data);
  });

  app.delete(
    '/profile/avatar',
    { onRequest: guard, schema: { response: { 200: OkSchema } } },
    async (request) => {
      // rule: any signed-in person, own photo
      const me = self(request);
      await removeAvatar(ctx, me.workspaceId, me.userId);
      return { ok: true };
    },
  );

  // Raw picture bytes, so this route has its own body parser.
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      ['image/jpeg', 'image/png', 'image/webp'],
      { parseAs: 'buffer', bodyLimit: AVATAR_MAX_BYTES },
      (_request, body, done) => done(null, body),
    );
    scope
      .withTypeProvider<TypeBoxTypeProvider>()
      .put(
        '/profile/avatar',
        { onRequest: guard, schema: { response: { 200: OkSchema } } },
        async (request, reply) => {
          // rule: any signed-in person, own photo
          const me = self(request);
          enforce(reply, limiter.hit(`avatar:${me.userId}`, 10));
          if (!Buffer.isBuffer(request.body)) {
            throw new AppError('validation_failed', {
              message: 'Choose a JPEG, PNG or WebP picture.',
            });
          }
          await saveAvatar(ctx, me.workspaceId, me.userId, request.body);
          return { ok: true };
        },
      );
  });
}
