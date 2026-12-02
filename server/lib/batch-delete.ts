import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';

const BATCH = 1000;
const MAX_BATCHES = 200;

/**
 * Deletes matching rows of one table in small statements, so no statement runs long or holds a
 * big lock. `table` and the column names inside `where` are written by this code, never taken
 * from a request. Returns the number of rows removed.
 */
export async function deleteInBatches(db: Executor, table: string, where: SQL): Promise<number> {
  if (!/^[a-z_]+$/.test(table)) throw new Error('Unsafe table name.');
  const name = sql.raw(`allov.${table}`);
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    const result = await db.execute(
      sql`delete from ${name} where ctid in (select ctid from ${name} where ${where} limit ${BATCH})`,
    );
    const removed = result.rowCount ?? 0;
    total += removed;
    if (removed < BATCH) break;
  }
  return total;
}
