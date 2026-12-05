import type { AppContext } from '../lib/context.js';

/**
 * Runs `work` only if no other instance holds the same Postgres advisory lock. Returns false
 * when another instance is already running it. The lock lives on one dedicated connection and
 * is released when the work ends, even if it throws.
 */
export async function withAdvisoryLock(
  ctx: AppContext,
  key: number,
  work: () => Promise<void>,
): Promise<boolean> {
  const client = await ctx.database.pool.connect();
  try {
    const result = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [key],
    );
    if (!result.rows[0]?.locked) return false;
    try {
      await work();
    } finally {
      await client.query('select pg_advisory_unlock($1)', [key]).catch(() => undefined);
    }
    return true;
  } finally {
    client.release();
  }
}
