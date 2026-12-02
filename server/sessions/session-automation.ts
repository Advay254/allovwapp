import { eq } from 'drizzle-orm';
import { AUTOMATION_DEFAULTS, withAutomationDefaults, type Automation } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { sessions } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';

const TTL_MS = 15_000;
const cache = new Map<string, { value: Automation; at: number }>();

/** Per session automation settings. Kept 15 seconds in memory and cleared on every change. */
export async function getAutomation(db: Executor, sessionId: string): Promise<Automation> {
  const hit = cache.get(sessionId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const rows = await db
    .select({ automation: sessions.automation })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .limit(1);
  const value = rows[0] ? withAutomationDefaults(rows[0].automation) : AUTOMATION_DEFAULTS;
  if (cache.size > 500) cache.clear();
  cache.set(sessionId, { value, at: Date.now() });
  return value;
}

export async function setAutomation(
  db: Executor,
  sessionId: string,
  value: Automation,
): Promise<Automation> {
  const rows = await db
    .update(sessions)
    .set({ automation: value, updatedAt: new Date() })
    .where(eq(sessions.id, sessionId))
    .returning({ id: sessions.id });
  if (!rows[0]) throw new AppError('not_found');
  cache.delete(sessionId);
  return value;
}
