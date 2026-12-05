import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { sessionLeases } from '../db/schema.js';

/** A lease lasts 45 seconds and is judged on the database clock, so server clocks do not matter. */
export const LEASE_SECONDS = 45;
const LEASE_EXPIRY = sql.raw(`now() + interval '${LEASE_SECONDS} seconds'`);

/** The socket stops this long before the lease would run out. */
export const LEASE_SAFETY_MS = 5000;

/** Takes the lease if it is free, expired or already ours. True when we hold it afterwards. */
export async function acquireLease(
  db: Executor,
  session: { id: string; workspaceId: string },
  ownerId: string,
): Promise<boolean> {
  const rows = await db
    .insert(sessionLeases)
    .values({
      sessionId: session.id,
      workspaceId: session.workspaceId,
      ownerId,
      expiresAt: LEASE_EXPIRY,
    })
    .onConflictDoUpdate({
      target: sessionLeases.sessionId,
      set: { ownerId, expiresAt: LEASE_EXPIRY, updatedAt: sql`now()` },
      setWhere: or(eq(sessionLeases.ownerId, ownerId), lt(sessionLeases.expiresAt, sql`now()`)),
    })
    .returning({ ownerId: sessionLeases.ownerId });
  return rows[0]?.ownerId === ownerId;
}

/** Renews every lease we hold in one statement. Returns the ids that are still ours. */
export async function renewLeases(
  db: Executor,
  ownerId: string,
  sessionIds: string[],
): Promise<Set<string>> {
  if (sessionIds.length === 0) return new Set();
  const rows = await db
    .update(sessionLeases)
    .set({ expiresAt: LEASE_EXPIRY, updatedAt: sql`now()` })
    .where(and(eq(sessionLeases.ownerId, ownerId), inArray(sessionLeases.sessionId, sessionIds)))
    .returning({ id: sessionLeases.sessionId });
  return new Set(rows.map((row) => row.id));
}

export async function releaseLease(
  db: Executor,
  sessionId: string,
  ownerId: string,
): Promise<void> {
  await db
    .delete(sessionLeases)
    .where(and(eq(sessionLeases.sessionId, sessionId), eq(sessionLeases.ownerId, ownerId)));
}

export async function releaseAllLeases(db: Executor, ownerId: string): Promise<void> {
  await db.delete(sessionLeases).where(eq(sessionLeases.ownerId, ownerId));
}
