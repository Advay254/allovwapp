import { and, eq, sql } from 'drizzle-orm';
import type { Settings } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { messages, systemMeta } from '../db/schema.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';

type Rules = Settings['messaging'];

export interface Counts {
  minute: number;
  hour: number;
  day: number;
  /** Sends and failures inside the slowdown window. */
  recentSent: number;
  recentFailed: number;
}

export interface Pacing {
  caps: { minute: number; hour: number; day: number };
  /** Multiplies the wait between two sends. */
  gapFactor: number;
  slowedDown: boolean;
  /** Most recent sends failed. New sends wait until the failures age out of the window. */
  paused: boolean;
  failureRatePercent: number;
  sample: number;
  warmup: { day: number; days: number; cap: number } | null;
}

/** Linear rise from the start cap to the normal cap. Day 0 is the day the warm-up began. */
export function warmupCap(start: number, days: number, normal: number, day: number): number {
  if (day >= days) return normal;
  return Math.min(normal, Math.round(start + ((normal - start) * day) / days));
}

/** Decides the caps and gaps from real counts. A slowdown doubles gaps and halves caps. */
export function pacingFor(rules: Rules, counts: Counts, warmupDay: number | null): Pacing {
  const sample = counts.recentSent + counts.recentFailed;
  const slowedDown =
    rules.slowdownEnabled &&
    sample >= rules.slowdownMinSample &&
    (counts.recentFailed * 100) / sample >= rules.slowdownFailurePercent;
  const rate = sample === 0 ? 0 : Math.round((counts.recentFailed * 100) / sample);
  const paused =
    rules.autoPauseEnabled && sample >= rules.slowdownMinSample && rate >= rules.autoPausePercent;
  const k = slowedDown ? 2 : 1;
  const warm =
    warmupDay === null
      ? null
      : {
          day: warmupDay,
          days: rules.warmupDays,
          cap: warmupCap(rules.warmupStartCap, rules.warmupDays, rules.perDayCap, warmupDay),
        };
  const day = Math.max(1, Math.floor((warm ? warm.cap : rules.perDayCap) / k));
  return {
    caps: {
      minute: Math.max(1, Math.floor(rules.perMinuteCap / k)),
      hour: Math.max(1, Math.min(Math.floor(rules.perHourCap / k), day)),
      day,
    },
    gapFactor: k,
    slowedDown,
    paused,
    failureRatePercent: rate,
    sample,
    warmup: warm,
  };
}

/** Which cap is full, and how long until a send fits again. Null means the message may go. */
export function waitFor(
  counts: Counts,
  caps: Pacing['caps'],
): { window: 'minute' | 'hour' | 'day'; retryMs: number } | null {
  if (counts.day >= caps.day) return { window: 'day', retryMs: 3_600_000 };
  if (counts.hour >= caps.hour) return { window: 'hour', retryMs: 60_000 };
  if (counts.minute >= caps.minute) return { window: 'minute', retryMs: 5_000 };
  return null;
}

/** Real counts from the messages table, so a restart loses nothing. Dashboard sends count too. */
export async function countSends(
  db: Executor,
  sessionId: string,
  windowMinutes: number,
): Promise<Counts> {
  const [row] = await db
    .select({
      minute: sql<number>`count(*) filter (where ${messages.sentAt} > now() - interval '1 minute')`,
      hour: sql<number>`count(*) filter (where ${messages.sentAt} > now() - interval '1 hour')`,
      day: sql<number>`count(*) filter (where ${messages.sentAt} > now() - interval '24 hours')`,
      recentSent: sql<number>`count(*) filter (where ${messages.status} <> 'failed' and ${messages.sentAt} > now() - make_interval(mins => ${windowMinutes}))`,
      recentFailed: sql<number>`count(*) filter (where ${messages.status} = 'failed' and ${messages.updatedAt} > now() - make_interval(mins => ${windowMinutes}))`,
    })
    .from(messages)
    .where(and(eq(messages.sessionId, sessionId), eq(messages.direction, 'outbound')));
  const n = (v: unknown) => Number(v ?? 0);
  return {
    minute: n(row?.minute),
    hour: n(row?.hour),
    day: n(row?.day),
    recentSent: n(row?.recentSent),
    recentFailed: n(row?.recentFailed),
  };
}

const warmupKey = (sessionId: string) => `warmup:${sessionId}`;

/** The warm-up day of a session (0 on the first day), or null when warm-up is off for it. */
export async function warmupDay(db: Executor, sessionId: string): Promise<number | null> {
  const [row] = await db
    .select({ value: systemMeta.value })
    .from(systemMeta)
    .where(eq(systemMeta.key, warmupKey(sessionId)))
    .limit(1);
  if (!row) return null;
  return Math.max(0, Math.floor((Date.now() - Date.parse(row.value)) / 86_400_000));
}

export async function setWarmup(db: Executor, sessionId: string, on: boolean): Promise<void> {
  if (!on) {
    await db.delete(systemMeta).where(eq(systemMeta.key, warmupKey(sessionId)));
    return;
  }
  await db
    .insert(systemMeta)
    .values({ key: warmupKey(sessionId), value: new Date().toISOString() })
    .onConflictDoNothing();
}

/** Remembers whether a session is slowed down or paused, and sends a webhook event when that changes. */
export async function syncPacingState(
  db: Executor,
  workspaceId: string,
  sessionId: string,
  pacing: Pacing,
  windowMinutes: number,
): Promise<string[]> {
  const emitted: string[] = [];
  const states: [string, string, boolean][] = [
    ['slowed', 'session.slowed_down', pacing.slowedDown],
    ['paused', 'session.paused', pacing.paused],
  ];
  for (const [prefix, event, active] of states) {
    const key = `${prefix}:${sessionId}`;
    const [row] = await db
      .select({ value: systemMeta.value })
      .from(systemMeta)
      .where(eq(systemMeta.key, key))
      .limit(1);
    if (active === (row !== undefined)) continue;
    if (active) await db.insert(systemMeta).values({ key, value: '1' }).onConflictDoNothing();
    else await db.delete(systemMeta).where(eq(systemMeta.key, key));
    await enqueueWebhookEvent(db, workspaceId, event as 'session.slowed_down' | 'session.paused', {
      sessionId,
      active,
      failureRatePercent: pacing.failureRatePercent,
      sample: pacing.sample,
      windowMinutes,
    });
    emitted.push(`${event}:${active ? 'on' : 'off'}`);
  }
  return emitted;
}
