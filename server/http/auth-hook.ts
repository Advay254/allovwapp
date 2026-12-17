import type { FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { workspaceMembers } from '../db/schema.js';
import { guestMayCall } from '../members/guest-mask.js';
import { CSRF_HEADER } from '@allov/shared';
import { cookieName, validateSession, type AuthContext } from '../auth/auth-session.js';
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
  const name = cookieName(ctx.config.secureCookies);
  const csrfHeader = CSRF_HEADER.toLowerCase();
  return async (request: FastifyRequest): Promise<void> => {
    const token = request.cookies[name];
    if (!token) throw new AppError('unauthenticated');
    const session = await validateSession(ctx.database.db, token);
    if (!session) throw new AppError('unauthenticated');
    if (!SAFE_METHODS.has(request.method)) {
      const header = request.headers[csrfHeader];
      if (typeof header !== 'string' || !safeEqual(header, session.csrfSecret)) {
        throw new AppError('csrf_failed');
      }
    }
    // A guest is refused here, so no route can forget to check. The list of what a guest may read is in guest-mask.ts.
    const [guest] = await ctx.database.db
      .select({ id: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, session.userId), eq(workspaceMembers.role, 'guest')))
      .limit(1);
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
