import type { FastifyRequest } from 'fastify';
import { CONFIRMING_ROLES, CONFIRM_HEADER, type ConfirmAction } from '@allov/shared';
import { consumeConfirmation } from '../auth/auth-confirm.js';
import { AppError } from '../lib/app-error.js';
import type { Principal } from './principal.js';

/**
 * Destructive actions: a signed in owner or admin, plus a single use token from POST /auth/confirm
 * (their own password) for this action and this target. Developers, read only people and API
 * keys are never allowed.
 */
export function requireConfirmation(
  request: FastifyRequest,
  principal: Principal,
  action: ConfirmAction,
  targetId: string,
): void {
  if (principal.kind !== 'user' || !principal.userId) throw new AppError('dashboard_only');
  if (!principal.role || !CONFIRMING_ROLES.includes(principal.role))
    throw new AppError('forbidden');
  const token = request.headers[CONFIRM_HEADER.toLowerCase()];
  if (typeof token !== 'string' || token === '') throw new AppError('confirmation_required');
  if (!consumeConfirmation(token, principal.userId, action, targetId)) {
    throw new AppError('confirmation_invalid');
  }
}
