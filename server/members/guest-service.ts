import { and, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { authSessions, users, workspaceMembers } from '../db/schema.js';
import { guestInvites } from '../db/schema-members.js';
import { AppError } from '../lib/app-error.js';
import { randomToken, sha256Hex } from '../lib/crypto.js';

export const GUEST_MAX_MS = 30 * 24 * 3_600_000;
export const GUEST_MIN_MS = 5 * 60_000;
const CODE_PATTERN = /^[A-Za-z0-9_-]{30,80}$/;

export interface GuestItem {
  id: string;
  label: string;
  createdBy: string | null;
  expiresAt: string;
  lastSeenAt: string | null;
  status: 'active' | 'expired' | 'revoked';
}

export async function isGuestUser(db: Executor, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, 'guest')))
    .limit(1);
  return row !== undefined;
}

/** Creates the guest user, its membership and the invite. The code is returned once and stored only as a hash. */
export async function createGuestInvite(
  db: Executor,
  input: { workspaceId: string; createdBy: string; label: string; durationMs: number },
): Promise<{ id: string; code: string; expiresAt: Date }> {
  if (!(input.durationMs >= GUEST_MIN_MS && input.durationMs <= GUEST_MAX_MS)) {
    throw new AppError('validation_failed', {
      message: 'A guest invite lasts between 5 minutes and 30 days.',
    });
  }
  const label = input.label.trim().slice(0, 60);
  if (!label) throw new AppError('validation_failed', { message: 'Give the guest a label.' });
  const code = randomToken(32);
  const expiresAt = new Date(Date.now() + input.durationMs);
  return db.transaction(async (tx) => {
    // A guest has no password. The stored value is not a valid hash, so no password ever matches.
    const [user] = await tx
      .insert(users)
      .values({ username: `guest-${randomToken(6).toLowerCase()}`, passwordHash: '!guest' })
      .returning({ id: users.id });
    if (!user) throw new Error('The guest could not be created.');
    await tx
      .insert(workspaceMembers)
      .values({ workspaceId: input.workspaceId, userId: user.id, role: 'guest' });
    const [invite] = await tx
      .insert(guestInvites)
      .values({
        workspaceId: input.workspaceId,
        userId: user.id,
        label,
        codeHash: sha256Hex(code),
        createdBy: input.createdBy,
        expiresAt,
      })
      .returning({ id: guestInvites.id });
    if (!invite) throw new Error('The invite could not be created.');
    return { id: invite.id, code, expiresAt };
  });
}

export async function listGuests(db: Executor, workspaceId: string): Promise<GuestItem[]> {
  const rows = await db
    .select({
      id: guestInvites.id,
      label: guestInvites.label,
      createdBy: users.username,
      expiresAt: guestInvites.expiresAt,
      lastSeenAt: guestInvites.lastSeenAt,
      revokedAt: guestInvites.revokedAt,
    })
    .from(guestInvites)
    .leftJoin(users, eq(users.id, guestInvites.createdBy))
    .where(eq(guestInvites.workspaceId, workspaceId))
    .orderBy(desc(guestInvites.createdAt))
    .limit(200);
  const now = Date.now();
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    createdBy: row.createdBy,
    expiresAt: row.expiresAt.toISOString(),
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    status: row.revokedAt ? 'revoked' : row.expiresAt.getTime() <= now ? 'expired' : 'active',
  }));
}

/** Ends access at once: marks the invite, disables the user and removes every dashboard session. */
export async function revokeGuest(db: Executor, workspaceId: string, id: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .update(guestInvites)
      .set({ revokedAt: new Date() })
      .where(and(eq(guestInvites.id, id), eq(guestInvites.workspaceId, workspaceId)))
      .returning({ userId: guestInvites.userId, label: guestInvites.label });
    if (!invite) throw new AppError('not_found');
    await tx.update(users).set({ disabledAt: new Date() }).where(eq(users.id, invite.userId));
    await tx.delete(authSessions).where(eq(authSessions.userId, invite.userId));
    return invite.label;
  });
}

/** Finds a live invite for a code. Returns null for anything wrong, so callers cannot tell why. */
export async function findLiveInvite(db: Executor, code: string) {
  if (!CODE_PATTERN.test(code)) return null;
  const [row] = await db
    .select()
    .from(guestInvites)
    .where(
      and(
        eq(guestInvites.codeHash, sha256Hex(code)),
        isNull(guestInvites.revokedAt),
        gt(guestInvites.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The session of a guest never outlives the invite. */
export async function capSessionToInvite(
  db: Executor,
  sessionId: string,
  invite: { id: string; expiresAt: Date },
  normalExpiry: Date,
): Promise<Date> {
  const end = invite.expiresAt < normalExpiry ? invite.expiresAt : normalExpiry;
  await db.update(authSessions).set({ expiresAt: end }).where(eq(authSessions.id, sessionId));
  await db
    .update(guestInvites)
    .set({ lastSeenAt: new Date() })
    .where(eq(guestInvites.id, invite.id));
  return end;
}

/** Retention job: an expired or revoked guest is removed together with its user row. */
export async function pruneGuests(db: Executor, now = new Date()): Promise<number> {
  const old = await db
    .select({ userId: guestInvites.userId })
    .from(guestInvites)
    .where(lt(guestInvites.expiresAt, now));
  for (const row of old) await db.delete(users).where(eq(users.id, row.userId));
  return old.length;
}
