import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  API_KEY_PREFIX,
  WORKSPACE_HEADER,
  type ApiKeyScope,
  type WorkspaceRole,
} from '@allov/shared';
import { lookupKey, noteKeyUsed } from '../keys/apikey-cache.js';
import { guestMayCall } from '../members/guest-mask.js';
import { getSettings } from '../settings/settings-store.js';
import { enforce, limiter } from './rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { safeEqual, sha256Hex } from '../lib/crypto.js';
import { getMemberRole, listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { authenticate } from './auth-hook.js';

/** Who is calling: a signed in person (cookie) or an API key. Both belong to one workspace. */
export interface Principal {
  kind: 'user' | 'key';
  workspaceId: string;
  userId: string | null;
  /** Shown in audit entries. Never a secret. */
  actor: string;
  role: WorkspaceRole | null;
  scopes: ReadonlySet<string> | null;
  keyId: string | null;
  /** When the key stops working. A key it creates never outlives it. */
  keyExpiresAt?: Date | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal | null;
  }
}

const KEY_PATTERN = /^allov_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const WRITE_ROLES: ReadonlySet<WorkspaceRole> = new Set(['owner', 'admin', 'developer']);

export function keyPrefixOf(key: string): string {
  return key.slice(0, API_KEY_PREFIX.length + 8);
}

/**
 * Route hook for the gateway API. A Bearer API key wins when present. Otherwise the dashboard
 * cookie and CSRF rules apply unchanged (the existing authenticate hook runs).
 */
/** Actions that cost real work: AI, the tools, uploads, media and flow tests. They get a lower limit of their own. */
const HEAVY =
  /\/(tools|settings\/(ai|storage|tools)|messages\/upload|media|flows\/import|flows\/[^/]+\/(test|watch))(\/|$|\?)/i;

export function authenticatePrincipal(ctx: AppContext) {
  const cookieAuth = authenticate(ctx);
  const settings = getSettings(ctx);
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const header = request.headers.authorization;
    if (typeof header === 'string' && /^Bearer\s/i.test(header)) {
      const security = settings.instance().security;
      // Failed key checks count against the address, so a key cannot be guessed at speed.
      try {
        request.principal = await principalFromKey(ctx, header.replace(/^Bearer\s+/i, '').trim());
      } catch (err) {
        enforce(reply, limiter.hit(`public:${request.ip}`, security.publicPerMinute));
        throw err;
      }
      const key = request.principal.keyId ?? '';
      enforce(reply, limiter.hit(`key:${key}`, security.apiKeyPerMinute));
      if (HEAVY.test(request.url)) {
        enforce(reply, limiter.hit(`heavy:key:${key}`, security.heavyPerMinute));
      }
      return;
    }
    if (!request.cookies || Object.keys(request.cookies).length === 0) {
      enforce(
        reply,
        limiter.hit(`public:${request.ip}`, settings.instance().security.publicPerMinute),
      );
    }
    await cookieAuth(request);
    const auth = request.auth;
    if (!auth) throw new AppError('unauthenticated');
    // A new member or a reset password: only the password change is allowed until it is done.
    if (auth.mustChangePassword) throw new AppError('password_change_required');
    enforce(reply, limiter.hit(`user:${auth.userId}`, settings.instance().security.userPerMinute));
    if (HEAVY.test(request.url)) {
      enforce(
        reply,
        limiter.hit(`heavy:user:${auth.userId}`, settings.instance().security.heavyPerMinute),
      );
    }
    const db = ctx.database.db;
    const asked = request.headers[WORKSPACE_HEADER.toLowerCase()];
    let workspaceId: string | undefined;
    if (typeof asked === 'string' && asked !== '') {
      if (!UUID.test(asked)) throw new AppError('not_found');
      workspaceId = asked;
    } else {
      workspaceId = (await listWorkspacesForUser(db, auth.userId))[0]?.id;
    }
    if (!workspaceId) throw new AppError('forbidden');
    const role = await getMemberRole(db, auth.userId, workspaceId);
    if (!role) throw new AppError('not_found');
    if (role === 'guest' && !guestMayCall(request.method, request.url.split('?')[0] ?? '')) {
      throw new AppError('forbidden');
    }
    request.principal = {
      kind: 'user',
      workspaceId,
      userId: auth.userId,
      actor: auth.username,
      role,
      scopes: null,
      keyId: null,
    };
  };
}

async function principalFromKey(ctx: AppContext, key: string): Promise<Principal> {
  if (!KEY_PATTERN.test(key)) throw new AppError('invalid_api_key');
  const row = await lookupKey(ctx.database.db, keyPrefixOf(key));
  if (!row || !safeEqual(row.secretHash, sha256Hex(key))) throw new AppError('invalid_api_key');
  // Checked here and not in the lookup, so a cached row cannot outlive its expiry.
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) throw new AppError('invalid_api_key');
  noteKeyUsed(() => ctx.database.db, row.id);
  return {
    kind: 'key',
    workspaceId: row.workspaceId,
    userId: null,
    actor: `key:${row.name}`.slice(0, 80),
    role: null,
    scopes: new Set(row.scopes),
    keyId: row.id,
    keyExpiresAt: row.expiresAt,
  };
}

export function requirePrincipal(request: FastifyRequest): Principal {
  if (!request.principal) throw new AppError('unauthenticated');
  return request.principal;
}

/** Roles that may change things. read_only reads only. */
export function canWrite(principal: Principal): boolean {
  return principal.kind === 'user' && principal.role !== null && WRITE_ROLES.has(principal.role);
}

/** Every scope the key may use, including the reads that a write scope implies. */
export function heldScopes(principal: Principal): ReadonlySet<string> {
  const held = new Set(principal.scopes ?? []);
  if (held.has('sessions:write')) held.add('sessions:read');
  if (held.has('flows:write')) held.add('flows:read');
  return held;
}

/**
 * Checks one permission. People need a changing role for writes. Keys need the scope.
 * The scope sessions:write also allows reading sessions.
 */
export function authorize(principal: Principal, scope: ApiKeyScope, write: boolean): void {
  if (principal.kind === 'user') {
    if (write && !canWrite(principal)) throw new AppError('forbidden');
    return;
  }
  const scopes = principal.scopes ?? new Set<string>();
  const impliedRead =
    (scope === 'sessions:read' && scopes.has('sessions:write')) ||
    (scope === 'flows:read' && scopes.has('flows:write'));
  if (!scopes.has(scope) && !impliedRead) {
    throw new AppError('insufficient_scope', {
      message: `This API key needs the "${scope}" scope for this action.`,
    });
  }
}

/** Only people and keys that may change sessions ever see a pairing code or QR. */
export function mayViewChallenge(principal: Principal): boolean {
  if (principal.kind === 'user') return canWrite(principal);
  return principal.scopes?.has('sessions:write') === true;
}

/** Dashboard half of key management. A key goes through authorize(principal, 'keys:manage'). */
export function requireUserWriter(principal: Principal): void {
  if (principal.kind !== 'user' || !canWrite(principal)) throw new AppError('forbidden');
}
