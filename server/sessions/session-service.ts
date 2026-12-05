import { emitSessionStatusChange } from './session-status-hook.js';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { deleteInBatches } from '../lib/batch-delete.js';
import type { GatewaySession, SessionEventList, SessionStatus } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { sessionEvents, sessions } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { describeError, type Logger } from '../lib/log.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import { describeDropPattern } from './session-history.js';

export type SessionRow = typeof sessions.$inferSelect;

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const CREATE_LOCK_KEY = 7447210004;

export function toSessionDto(row: SessionRow): GatewaySession {
  const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);
  return {
    id: row.id,
    name: row.name,
    status: row.status as SessionStatus,
    desiredState: row.desiredState,
    phoneNumber: row.phoneNumber,
    linked: row.linkedAt !== null,
    linkedAt: iso(row.linkedAt),
    lastConnectedAt: iso(row.lastConnectedAt),
    lastDisconnectedAt: iso(row.lastDisconnectedAt),
    lastCloseCode: row.lastCloseCode,
    lastError: row.lastError,
    reconnectStreak: row.reconnectStreak,
    retriesAnswered: row.retriesAnswered,
    retriesUnanswered: row.retriesUnanswered,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function cleanSessionName(input: string): string {
  const name = input.replace(/\s+/g, ' ').trim();
  if (!NAME_PATTERN.test(name)) {
    throw new AppError('validation_failed', {
      message:
        'Use 1 to 60 characters: letters, digits, spaces, dots, underscores and hyphens, starting with a letter or digit.',
    });
  }
  return name;
}

export async function getSessionRow(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<SessionRow> {
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, id), eq(sessions.workspaceId, workspaceId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new AppError('not_found');
  return row;
}

export async function listSessionRows(db: Executor, workspaceId: string): Promise<SessionRow[]> {
  return db
    .select()
    .from(sessions)
    .where(eq(sessions.workspaceId, workspaceId))
    .orderBy(asc(sessions.createdAt))
    .limit(200);
}

/** Used by the worker, which looks after sessions of every workspace. */
export async function listAllSessionRows(db: Executor): Promise<SessionRow[]> {
  return db.select().from(sessions).orderBy(asc(sessions.createdAt)).limit(500);
}

export async function createSessionRow(
  db: Executor,
  workspaceId: string,
  rawName: string,
  maxSessions: number,
): Promise<SessionRow> {
  const name = cleanSessionName(rawName);
  // The lock makes the limit check and the insert one step, even with two requests at once.
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${CREATE_LOCK_KEY})`);
    const total = await tx.select({ n: count() }).from(sessions);
    if (Number(total[0]?.n ?? 0) >= maxSessions) {
      throw new AppError('session_limit_reached', {
        message: `The service allows at most ${maxSessions} sessions (MAX_SESSIONS).`,
      });
    }
    try {
      const rows = await tx.insert(sessions).values({ workspaceId, name }).returning();
      return rows[0];
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new AppError('session_name_taken');
      throw err;
    }
  });
  if (!created) throw new Error('The session could not be created.');
  return created;
}

export interface TransitionDetails {
  closeCode?: number | null;
  reason?: string | null;
  socketUptimeSeconds?: number | null;
  instanceId?: string;
  /** Extra columns to change together with the status. */
  patch?: Partial<typeof sessions.$inferInsert>;
}

const REASON_MAX = 300;

/**
 * Moves a session to a new status and records why. Every real change writes one
 * session_events row and one structured log line, and queues the session.status webhook event.
 * The reason text is cut to 300 characters and never holds credentials.
 */
export async function transitionStatus(
  db: Executor,
  session: { id: string; workspaceId: string; name: string },
  to: SessionStatus,
  details: TransitionDetails,
  log: Logger,
): Promise<{ from: string; changed: boolean }> {
  const current = await db
    .select({ status: sessions.status })
    .from(sessions)
    .where(eq(sessions.id, session.id))
    .limit(1);
  const from = current[0]?.status;
  if (from === undefined) return { from: 'deleted', changed: false };
  const reason = details.reason ? details.reason.slice(0, REASON_MAX) : null;
  const changed = from !== to;
  await db
    .update(sessions)
    .set({
      status: to,
      updatedAt: new Date(),
      ...(details.closeCode !== undefined ? { lastCloseCode: details.closeCode } : {}),
      ...(reason && to !== 'connected' ? { lastError: reason } : {}),
      ...details.patch,
    })
    .where(eq(sessions.id, session.id));
  if (!changed) return { from, changed };
  await db.insert(sessionEvents).values({
    sessionId: session.id,
    workspaceId: session.workspaceId,
    fromStatus: from,
    toStatus: to,
    closeCode: details.closeCode ?? null,
    reason,
    socketUptimeSeconds: details.socketUptimeSeconds ?? null,
    instanceId: details.instanceId ?? null,
  });
  log.info(
    {
      scope: 'session',
      sessionId: session.id,
      from,
      to,
      closeCode: details.closeCode ?? null,
      reason,
      socketUptimeSeconds: details.socketUptimeSeconds ?? null,
    },
    'Session status changed',
  );
  try {
    await enqueueWebhookEvent(db, session.workspaceId, 'session.status', {
      sessionId: session.id,
      name: session.name,
      status: to,
      previousStatus: from,
      closeCode: details.closeCode ?? null,
      reason,
    });
  } catch (err) {
    log.warn({ err: describeError(err) }, 'Could not queue the session.status event');
  }
  emitSessionStatusChange({
    workspaceId: session.workspaceId,
    sessionId: session.id,
    name: session.name,
    status: to,
    previousStatus: from,
    reason,
  });
  return { from, changed };
}

export async function listSessionEvents(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  limit: number,
): Promise<SessionEventList> {
  const rows = await db
    .select()
    .from(sessionEvents)
    .where(and(eq(sessionEvents.sessionId, sessionId), eq(sessionEvents.workspaceId, workspaceId)))
    .orderBy(desc(sessionEvents.at))
    .limit(Math.max(limit, 50));
  return {
    items: rows.slice(0, limit).map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      closeCode: row.closeCode,
      reason: row.reason,
      socketUptimeSeconds: row.socketUptimeSeconds,
    })),
    pattern: describeDropPattern(rows),
  };
}

/** Deletes the session events of one workspace that are older than the cutoff. */
export async function pruneSessionEvents(
  db: Executor,
  workspaceId: string,
  cutoff: Date,
): Promise<number> {
  return deleteInBatches(
    db,
    'session_events',
    sql`workspace_id = ${workspaceId} and at < ${cutoff}`,
  );
}

/** Adds to the counters of resend requests WhatsApp made for this session. */
export async function addRetryCounts(
  db: Executor,
  sessionId: string,
  counts: { answered: number; unanswered: number },
): Promise<void> {
  await db
    .update(sessions)
    .set({
      retriesAnswered: sql`${sessions.retriesAnswered} + ${counts.answered}`,
      retriesUnanswered: sql`${sessions.retriesUnanswered} + ${counts.unanswered}`,
    })
    .where(eq(sessions.id, sessionId));
}
