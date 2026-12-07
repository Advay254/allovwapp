import { eq } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { memberAccounts } from '../db/schema-members.js';

/** True when the person must choose a new password before doing anything else. */
export async function mustChangePassword(db: Executor, userId: string): Promise<boolean> {
  const rows = await db
    .select({ flag: memberAccounts.mustChangePassword })
    .from(memberAccounts)
    .where(eq(memberAccounts.userId, userId))
    .limit(1);
  return rows[0]?.flag === true;
}

/** Called after a person chose their own password. Clears the "must change" flag. */
export async function markPasswordChanged(db: Executor, userId: string): Promise<void> {
  await db
    .update(memberAccounts)
    .set({ mustChangePassword: false, passwordChangedAt: new Date() })
    .where(eq(memberAccounts.userId, userId));
}
