import type { FastifyRequest } from 'fastify';
import type { SessionResponse } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { listWorkspaceIdsForUser, listWorkspacesForUser } from '../workspaces/workspace-service.js';

export function tooManyAttempts(seconds: number): AppError {
  return new AppError('too_many_attempts', { headers: { 'Retry-After': String(seconds) } });
}

/** Writes the same audit entry into every workspace the user belongs to. Never throws. */
export async function auditForUser(
  ctx: AppContext,
  request: FastifyRequest,
  userId: string,
  action: string,
  username: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  try {
    const db = ctx.database.db;
    for (const workspaceId of await listWorkspaceIdsForUser(db, userId)) {
      await recordAudit(
        db,
        {
          workspaceId,
          actorUserId: userId,
          action,
          targetType: 'user',
          targetId: userId,
          metadata: { actor: username, ...metadata },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
    }
  } catch {
    request.log.error({ action }, 'Could not write an audit entry');
  }
}

export async function buildSessionResponse(
  ctx: AppContext,
  user: { id: string; username: string },
  csrfSecret: string,
  expiresAt: Date,
  mustChangePassword = false,
): Promise<SessionResponse> {
  return {
    user: { id: user.id, username: user.username },
    workspaces: await listWorkspacesForUser(ctx.database.db, user.id),
    csrfSecret,
    expiresAt: expiresAt.toISOString(),
    mustChangePassword,
  };
}
