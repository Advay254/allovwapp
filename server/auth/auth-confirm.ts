import { randomBytes } from 'node:crypto';
import type { ConfirmAction } from '@allov/shared';
import { sha256Hex } from '../lib/crypto.js';

const TTL_MS = 60_000;
const MAX_TOKENS = 1000;

interface Pending {
  userId: string;
  action: ConfirmAction;
  targetId: string;
  expiresAt: number;
}

const pending = new Map<string, Pending>();

function sweep(now: number): void {
  for (const [key, value] of pending) if (value.expiresAt <= now) pending.delete(key);
}

/**
 * Issues a single use token for one action on one target. It lives 60 seconds in memory, so it
 * is valid on the instance that issued it. Only a hash of the token is kept.
 */
export function issueConfirmation(userId: string, action: ConfirmAction, targetId: string): string {
  const now = Date.now();
  sweep(now);
  if (pending.size >= MAX_TOKENS) pending.clear();
  const token = randomBytes(32).toString('base64url');
  pending.set(sha256Hex(token), { userId, action, targetId, expiresAt: now + TTL_MS });
  return token;
}

/** True once for a matching token. The token is gone after this call, whatever the result. */
export function consumeConfirmation(
  token: string,
  userId: string,
  action: ConfirmAction,
  targetId: string,
): boolean {
  const key = sha256Hex(token);
  const found = pending.get(key);
  pending.delete(key);
  if (!found || found.expiresAt <= Date.now()) return false;
  return found.userId === userId && found.action === action && found.targetId === targetId;
}

export const CONFIRMATION_SECONDS = TTL_MS / 1000;
