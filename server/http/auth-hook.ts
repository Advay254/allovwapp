import type { FastifyRequest } from 'fastify';
import { guestMayCall } from '../members/guest-mask.js';
import { isGuestUser } from '../members/guest-service.js';
import { CSRF_HEADER } from '@allov/shared';
import { requestSession, validateSession, type AuthContext } from '../auth/auth-session.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { safeEqual } from '../lib/crypto.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext | null;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Route hook that requires a live session. Any request that changes state must also carry
 * the X-Allov-CSRF header that matches the secret stored with the session.
 */
export function authenticate(ctx: AppContext) {
  const csrfHeader = CSRF_HEADER.toLowerCase();
  return async (request: FastifyRequest): Promise<void> => {
    const { token, guestView } = requestSession(request, ctx.config.secureCookies);
    if (!token) throw new AppError('unauthenticated');
    const session = await validateSession(ctx.database.db, token);
    if (!session) throw new AppError('unauthenticated');
    if (!SAFE_METHODS.has(request.method)) {
      const header = request.headers[csrfHeader];
      if (typeof header !== 'string' || !safeEqual(header, session.csrfSecret)) {
        throw new AppError('csrf_failed');
      }
    }
    // A guest is refused here, so no route can forget to check. The list of what a guest may do is in guest-mask.ts.
    const guest = await isGuestUser(ctx.database.db, session.userId);
    // A guest session only counts in the guest view, and a member's only outside it.
    if (guest !== guestView) throw new AppError('unauthenticated');
    if (guest && !guestMayCall(request.method, request.url.split('?')[0] ?? '')) {
      throw new AppError('forbidden');
    }
    request.auth = session;
  };
}

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw new AppError('unauthenticated');
  return request.auth;
}
