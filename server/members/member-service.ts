import { and, asc, count, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Member, Profile, WorkspaceRole } from '@allov/shared';
import { revokeAllSessions } from '../auth/auth-session.js';
import { hashPassword } from '../auth/auth-password.js';
import type { Executor } from '../db/connection.js';
import { users, workspaceMembers, workspaces } from '../db/schema.js';
import { memberAccounts } from '../db/schema-members.js';
import { AppError } from '../lib/app-error.js';
import { canAssignRole, canManageMember } from './member-rules.js';
import { generateTemporaryPassword } from './member-password.js';

export interface Actor {
  userId: string;
  role: WorkspaceRole;
}

const creator = alias(users, 'creator');

const columns = {
  id: users.id,
  username: users.username,
  role: workspaceMembers.role,
  disabledAt: users.disabledAt,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  mustChange: memberAccounts.mustChangePassword,
  createdByName: creator.username,
};

type Row = {
  id: string;
  username: string;
  role: WorkspaceRole;
  disabledAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  mustChange: boolean | null;
  createdByName: string | null;
};

function toMember(row: Row): Member {
  return {
    id: row.id,
    username: row.username,
    role: row.role as Member['role'],
    status: row.disabledAt ? 'disabled' : 'active',
    mustChangePassword: row.mustChange === true,
    lastSignInAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdByName,
  };
}

function baseQuery(db: Executor, workspaceId: string, extra?: SQL) {
  return db
    .select(columns)
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .leftJoin(memberAccounts, eq(memberAccounts.userId, users.id))
    .leftJoin(creator, eq(creator.id, memberAccounts.createdBy))
    .where(
      and(eq(workspaceMembers.workspaceId, workspaceId), ne(workspaceMembers.role, 'guest'), extra),
    );
}

export async function listMembers(db: Executor, workspaceId: string): Promise<Member[]> {
  const rows = await baseQuery(db, workspaceId).orderBy(asc(users.createdAt)).limit(500);
  return rows.map(toMember);
}

/** A member of this workspace, or not_found. Another workspace's people are never visible. */
export async function getMember(db: Executor, workspaceId: string, id: string): Promise<Member> {
  const rows = await baseQuery(db, workspaceId, eq(users.id, id)).limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return toMember(rows[0]);
}

export async function getProfile(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<Omit<Profile, 'photoStorage' | 'photoVersion'>> {
  // Your own profile, so a guest is included here although the member lists leave guests out.
  const [row] = await db
    .select(columns)
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .leftJoin(memberAccounts, eq(memberAccounts.userId, users.id))
    .leftJoin(creator, eq(creator.id, memberAccounts.createdBy))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(users.id, id)))
    .limit(1);
  if (!row) throw new AppError('not_found');
  const m = toMember(row);
  return {
    id: m.id,
    username: m.username,
    role: m.role as Profile['role'],
    mustChangePassword: m.mustChangePassword,
    createdAt: m.createdAt,
    lastSignInAt: m.lastSignInAt,
  };
}

async function activeOwners(db: Executor, workspaceId: string): Promise<number> {
  const rows = await db
    .select({ n: count() })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.role, 'owner'),
        isNull(users.disabledAt),
      ),
    );
  return Number(rows[0]?.n ?? 0);
}

/** Serialises member changes in one workspace, so two owners cannot remove each other at once. */
async function locked<T>(
  db: Executor,
  workspaceId: string,
  work: (tx: Executor) => Promise<T>,
): Promise<T> {
  return (
    db as unknown as { transaction: <R>(fn: (tx: Executor) => Promise<R>) => Promise<R> }
  ).transaction(async (tx) => {
    await tx.execute(
      sql`select id from ${workspaces} where ${workspaces.id} = ${workspaceId} for update`,
    );
    return work(tx);
  });
}

/** Rules that every change to an existing member follows. Throws when the change is not allowed. */
async function guardChange(
  tx: Executor,
  workspaceId: string,
  actor: Actor,
  target: Member,
  bootstrapUsername: string,
  kind: 'role' | 'disable' | 'reset' | 'remove' | 'enable',
): Promise<void> {
  if (target.id === actor.userId) {
    throw new AppError('forbidden', {
      message:
        kind === 'role'
          ? 'Nobody can change their own role.'
          : 'Use your profile to manage your own account.',
    });
  }
  if (!canManageMember(actor.role, target.role)) throw new AppError('forbidden');
  const protectsOwner = kind === 'role' || kind === 'disable' || kind === 'remove';
  if (protectsOwner && target.username === bootstrapUsername) {
    throw new AppError('forbidden', {
      message: 'The owner account that comes from the environment cannot be changed here.',
    });
  }
  if (protectsOwner && target.role === 'owner' && target.status === 'active') {
    if ((await activeOwners(tx, workspaceId)) <= 1) throw new AppError('last_owner');
  }
}

export async function createMember(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  input: { username: string; role: WorkspaceRole },
): Promise<{ member: Member; temporaryPassword: string }> {
  if (!canAssignRole(actor.role, input.role)) throw new AppError('forbidden');
  const username = input.username.trim().toLowerCase();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const id = await locked(db, workspaceId, async (tx) => {
    const taken = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    if (taken[0]) throw new AppError('username_taken');
    const created = await tx
      .insert(users)
      .values({ username, passwordHash })
      .returning({ id: users.id });
    const userId = created[0]?.id as string;
    await tx
      .insert(memberAccounts)
      .values({ userId, mustChangePassword: true, createdBy: actor.userId });
    await tx.insert(workspaceMembers).values({ workspaceId, userId, role: input.role });
    return userId;
  });
  return { member: await getMember(db, workspaceId, id), temporaryPassword };
}

export async function changeRole(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  targetId: string,
  role: WorkspaceRole,
  bootstrapUsername: string,
): Promise<{ member: Member; previousRole: WorkspaceRole }> {
  const previous = await locked(db, workspaceId, async (tx) => {
    const target = await getMember(tx, workspaceId, targetId);
    await guardChange(tx, workspaceId, actor, target, bootstrapUsername, 'role');
    if (!canAssignRole(actor.role, role)) throw new AppError('forbidden');
    await tx
      .update(workspaceMembers)
      .set({ role })
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, targetId)),
      );
    return target.role;
  });
  return { member: await getMember(db, workspaceId, targetId), previousRole: previous };
}

export async function setDisabled(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  targetId: string,
  disabled: boolean,
  bootstrapUsername: string,
): Promise<Member> {
  await locked(db, workspaceId, async (tx) => {
    const target = await getMember(tx, workspaceId, targetId);
    await guardChange(
      tx,
      workspaceId,
      actor,
      target,
      bootstrapUsername,
      disabled ? 'disable' : 'enable',
    );
    await tx
      .update(users)
      .set({ disabledAt: disabled ? new Date() : null })
      .where(eq(users.id, targetId));
    // A disabled member is signed out of every browser at once.
    if (disabled) await revokeAllSessions(tx, targetId);
  });
  return getMember(db, workspaceId, targetId);
}

export async function resetMemberPassword(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  targetId: string,
  bootstrapUsername: string,
): Promise<{ member: Member; temporaryPassword: string }> {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await locked(db, workspaceId, async (tx) => {
    const target = await getMember(tx, workspaceId, targetId);
    await guardChange(tx, workspaceId, actor, target, bootstrapUsername, 'reset');
    await tx.update(users).set({ passwordHash }).where(eq(users.id, targetId));
    await tx
      .insert(memberAccounts)
      .values({ userId: targetId, mustChangePassword: true })
      .onConflictDoUpdate({ target: memberAccounts.userId, set: { mustChangePassword: true } });
    await revokeAllSessions(tx, targetId);
  });
  return { member: await getMember(db, workspaceId, targetId), temporaryPassword };
}

export async function removeMember(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  targetId: string,
  bootstrapUsername: string,
): Promise<Member> {
  return locked(db, workspaceId, async (tx) => {
    const target = await getMember(tx, workspaceId, targetId);
    await guardChange(tx, workspaceId, actor, target, bootstrapUsername, 'remove');
    await tx
      .delete(workspaceMembers)
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, targetId)),
      );
    await revokeAllSessions(tx, targetId);
    const left = await tx
      .select({ n: count() })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, targetId));
    // A person with no workspace left has nothing to sign in to, so the account goes too.
    if (Number(left[0]?.n ?? 0) === 0) await tx.delete(users).where(eq(users.id, targetId));
    return target;
  });
}

/** The owner hands the owner role to an active admin and becomes an admin. There is always exactly one owner. */
export async function transferOwnership(
  db: Executor,
  workspaceId: string,
  actor: Actor,
  targetId: string,
): Promise<Member> {
  if (actor.role !== 'owner') throw new AppError('forbidden');
  await locked(db, workspaceId, async (tx) => {
    const target = await getMember(tx, workspaceId, targetId);
    if (target.id === actor.userId) throw new AppError('forbidden');
    if (target.role !== 'admin' || target.status !== 'active') {
      throw new AppError('validation_failed', {
        message: 'Ownership can only go to an active admin.',
      });
    }
    const scope = (userId: string) =>
      and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId));
    await tx.update(workspaceMembers).set({ role: 'admin' }).where(scope(actor.userId));
    await tx.update(workspaceMembers).set({ role: 'owner' }).where(scope(targetId));
  });
  return getMember(db, workspaceId, targetId);
}
