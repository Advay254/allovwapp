import { eq } from 'drizzle-orm';
import {
  LINK_LIMITS,
  type LinkMethod,
  type LinkState,
  type LinkStatus,
  type SessionStatus,
} from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { sessionChallenges } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { aadChallenge, type CryptoBox } from '../lib/crypto-box.js';
import { parsePhoneDigits } from '../lib/phone.js';
import { wake } from '../lib/wake.js';
import { deleteSessionCredentials } from './session-credentials.js';
import { transitionStatus, type SessionRow } from './session-service.js';
import type { Logger } from '../lib/log.js';

export type ChallengeRow = typeof sessionChallenges.$inferSelect;

interface Payload {
  phone?: string;
  code?: string;
  qr?: string;
}

const HOUR_MS = 60 * 60 * 1000;

export function isActive(challenge: ChallengeRow | undefined, now = new Date()): boolean {
  return (
    !!challenge &&
    (challenge.state === 'requested' || challenge.state === 'ready') &&
    challenge.expiresAt.getTime() > now.getTime()
  );
}

export async function readChallenge(
  db: Executor,
  sessionId: string,
): Promise<ChallengeRow | undefined> {
  const rows = await db
    .select()
    .from(sessionChallenges)
    .where(eq(sessionChallenges.sessionId, sessionId))
    .limit(1);
  return rows[0];
}

export function readPayload(box: CryptoBox, challenge: ChallengeRow): Payload {
  if (!challenge.payload) return {};
  try {
    return JSON.parse(box.open(challenge.payload, aadChallenge(challenge.sessionId))) as Payload;
  } catch {
    return {};
  }
}

function waitText(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 90) return `${seconds} seconds`;
  return `${Math.ceil(seconds / 60)} minutes`;
}

function windowAttempts(challenge: ChallengeRow | undefined, now: Date): number {
  if (!challenge) return 0;
  return now.getTime() - challenge.attemptWindowStartedAt.getTime() < HOUR_MS
    ? challenge.attemptsInWindow
    : 0;
}

export interface StartLinkInput {
  method: LinkMethod;
  phone?: string;
  userId: string | null;
}

/**
 * Starts a link attempt. The API only records the intent. The worker owns the socket.
 * Credentials of an unlinked session are deleted here, which is one of the four places where
 * that is allowed. A linked session is refused.
 */
export async function startLink(
  db: Executor,
  box: CryptoBox,
  session: SessionRow,
  input: StartLinkInput,
  log: Logger,
  now = new Date(),
): Promise<void> {
  if (session.linkedAt) throw new AppError('session_already_linked');
  if (session.desiredState === 'logout_requested' || session.desiredState === 'delete_requested') {
    throw new AppError('validation_failed', { message: 'This session is being removed.' });
  }
  let payload: string | null = null;
  if (input.method === 'pairing_code') {
    const phone =
      input.phone !== undefined
        ? parsePhoneDigits(input.phone.replace(/[\s+()-]/g, '').replace(/^00/, ''))
        : null;
    if (!phone) throw new AppError('invalid_phone_number');
    payload = box.seal(JSON.stringify({ phone } satisfies Payload), aadChallenge(session.id));
  }

  const existing = await readChallenge(db, session.id);
  if (isActive(existing, now)) throw new AppError('link_in_progress');

  const used = windowAttempts(existing, now);
  if (used >= LINK_LIMITS.attemptsPerHour && existing) {
    const wait = existing.attemptWindowStartedAt.getTime() + HOUR_MS - now.getTime();
    throw new AppError('link_rate_limited', {
      message: `You have used all ${LINK_LIMITS.attemptsPerHour} link attempts for this hour. Try again in ${waitText(wait)}.`,
      headers: { 'Retry-After': String(Math.max(1, Math.ceil(wait / 1000))) },
    });
  }
  if (input.method === 'pairing_code' && existing?.codeRequestedAt) {
    const wait =
      existing.codeRequestedAt.getTime() + LINK_LIMITS.codeSpacingSeconds * 1000 - now.getTime();
    if (wait > 0) {
      throw new AppError('link_rate_limited', {
        message: `A pairing code was requested a moment ago. Wait ${waitText(wait)} before asking for another.`,
        headers: { 'Retry-After': String(Math.max(1, Math.ceil(wait / 1000))) },
      });
    }
  }

  const windowStart = used === 0 ? now : (existing?.attemptWindowStartedAt ?? now);
  const values = {
    sessionId: session.id,
    workspaceId: session.workspaceId,
    method: input.method,
    state: 'requested',
    payload,
    failureReason: null,
    requestedBy: input.userId,
    startedAt: now,
    expiresAt: new Date(now.getTime() + LINK_LIMITS.attemptTimeoutSeconds * 1000),
    attemptWindowStartedAt: windowStart,
    attemptsInWindow: used + 1,
    updatedAt: now,
  };
  await db.transaction(async (tx) => {
    await deleteSessionCredentials(tx, session.id);
    await tx
      .insert(sessionChallenges)
      .values(values)
      // The time of the last code is kept, so the 60 second rule cannot be skipped by restarting.
      .onConflictDoUpdate({ target: sessionChallenges.sessionId, set: values });
    await transitionStatus(
      tx,
      session,
      'connecting',
      { patch: { desiredState: 'running', lastError: null, reconnectStreak: 0 } },
      log,
    );
  });
  wake('sessions');
}

export async function getLinkStatus(
  db: Executor,
  box: CryptoBox,
  session: SessionRow,
  includeSecrets: boolean,
  now = new Date(),
): Promise<LinkStatus> {
  const challenge = await readChallenge(db, session.id);
  const active = isActive(challenge, now);
  let state: LinkState | null = (challenge?.state as LinkState | undefined) ?? null;
  if (challenge && !active && (state === 'requested' || state === 'ready')) state = 'expired';
  const payload = challenge && active && includeSecrets ? readPayload(box, challenge) : {};
  return {
    active,
    state,
    method: (challenge?.method as LinkMethod | undefined) ?? null,
    startedAt: challenge ? challenge.startedAt.toISOString() : null,
    expiresAt: challenge ? challenge.expiresAt.toISOString() : null,
    secondsLeft:
      challenge && active ? Math.ceil((challenge.expiresAt.getTime() - now.getTime()) / 1000) : 0,
    attemptsLeftThisHour: Math.max(0, LINK_LIMITS.attemptsPerHour - windowAttempts(challenge, now)),
    pairingCode: payload.code ?? null,
    qr: payload.qr ?? null,
    failureReason: challenge && !active ? challenge.failureReason : null,
    sessionStatus: session.status as SessionStatus,
  };
}

export async function cancelLink(
  db: Executor,
  session: SessionRow,
  now = new Date(),
): Promise<void> {
  const challenge = await readChallenge(db, session.id);
  if (!isActive(challenge, now)) throw new AppError('link_not_active');
  await db
    .update(sessionChallenges)
    .set({ state: 'cancelled', payload: null, updatedAt: now })
    .where(eq(sessionChallenges.sessionId, session.id));
  wake('sessions');
}

// Worker side -------------------------------------------------------------------------------

export async function markChallengeReady(
  db: Executor,
  box: CryptoBox,
  challenge: ChallengeRow,
  patch: Payload,
  codeRequested: boolean,
): Promise<void> {
  const next = { ...readPayload(box, challenge), ...patch };
  await db
    .update(sessionChallenges)
    .set({
      state: 'ready',
      payload: box.seal(JSON.stringify(next), aadChallenge(challenge.sessionId)),
      updatedAt: new Date(),
      ...(codeRequested ? { codeRequestedAt: new Date() } : {}),
    })
    .where(eq(sessionChallenges.sessionId, challenge.sessionId));
}

/** Ends an attempt that did not link. The secrets are wiped, the counters stay. */
export async function endChallenge(
  db: Executor,
  sessionId: string,
  state: 'failed' | 'expired' | 'cancelled',
  reason: string | null,
): Promise<void> {
  await db
    .update(sessionChallenges)
    .set({ state, payload: null, failureReason: reason, updatedAt: new Date() })
    .where(eq(sessionChallenges.sessionId, sessionId));
}

/** After a successful link the challenge is deleted. */
export async function deleteChallenge(db: Executor, sessionId: string): Promise<void> {
  await db.delete(sessionChallenges).where(eq(sessionChallenges.sessionId, sessionId));
}
