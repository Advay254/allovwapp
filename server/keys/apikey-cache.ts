import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Executor } from '../db/connection.js';
import { apiKeys } from '../db/schema.js';

type KeyRow = typeof apiKeys.$inferSelect;

const TTL_MS = 30_000;
const MAX_ENTRIES = 500;
const FLUSH_MS = 60_000;

const cache = new Map<string, { row: KeyRow | null; at: number }>();
const used = new Set<string>();
let timer: NodeJS.Timeout | null = null;

/** Finds a live key by its prefix. The answer is kept 30 seconds, a miss included. */
export async function lookupKey(db: Executor, prefix: string): Promise<KeyRow | null> {
  const hit = cache.get(prefix);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.row;
  const rows = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.prefix, prefix), isNull(apiKeys.revokedAt)))
    .limit(1);
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(prefix, { row: rows[0] ?? null, at: Date.now() });
  return rows[0] ?? null;
}

export function forgetKeys(): void {
  cache.clear();
}

/** Remembers that a key was used. The database is written at most once a minute for all keys. */
export function noteKeyUsed(db: () => Executor, id: string): void {
  used.add(id);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const ids = [...used];
    used.clear();
    if (ids.length === 0) return;
    void db()
      .update(apiKeys)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          inArray(apiKeys.id, ids),
          or(
            isNull(apiKeys.lastUsedAt),
            lt(apiKeys.lastUsedAt, sql`now() - interval '50 seconds'`),
          ),
        ),
      )
      .catch(() => undefined);
  }, FLUSH_MS);
  timer.unref();
}
