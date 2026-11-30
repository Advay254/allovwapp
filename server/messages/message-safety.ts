/**
 * Sending safety rules, ported from the older gateway and enforced on the server. They protect
 * the phone number: a new number must warm up slowly, cold outreach is limited hard, messages
 * are spaced like a person would send them, and copy and paste floods are stopped.
 *
 * Replies to people who wrote first are never limited by the cold outreach rules. The numbers
 * below are ceilings in code. They cannot be raised by a setting.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type SendClass = 'reply' | 'known' | 'first' | 'group';

/** Age is counted in days since the number was linked. Day 1 is the first 24 hours. */
export const WARMUP_SCHEDULE = [
  { fromDay: 1, toDay: 3, messagesPerDay: 200, firstContactPerDay: 10 },
  { fromDay: 4, toDay: 7, messagesPerDay: 400, firstContactPerDay: 20 },
  { fromDay: 8, toDay: 14, messagesPerDay: 700, firstContactPerDay: 40 },
  { fromDay: 15, toDay: 21, messagesPerDay: 1000, firstContactPerDay: 60 },
  { fromDay: 22, toDay: null, messagesPerDay: 1500, firstContactPerDay: 100 },
] as const;

const CEILING = { messagesPerDay: 1500, messagesPerMinute: 12, queueLength: 200 };
const FLOOR_FRACTION = 0.5;

/** Time between two sends, by who the recipient is. Milliseconds, minimum and maximum. */
export const GAPS: Record<SendClass, readonly [number, number]> = {
  reply: [1500, 5000],
  known: [3000, 10_000],
  first: [8000, 25_000],
  group: [1500, 5000],
};

export const DUPLICATE_WINDOW_MS = 60_000;
export const BULK_WINDOW_MS = HOUR;
export const BULK_MAX_RECIPIENTS = 5;
/** A cold message waiting for an answer blocks another one to the same number this long. */
export const AWAITING_REPLY_MS = 25 * HOUR;
export const QUEUE_ITEM_TTL_MS = 30 * 60_000;

export interface Limits {
  messagesPerDay: number;
  coldOutreachPerDay: number;
  messagesPerHour: number;
  messagesPerMinute: number;
  queueLength: number;
}

export function ageInDays(linkedAt: Date, now: number): number {
  return Math.floor((now - linkedAt.getTime()) / DAY) + 1;
}

export function stageFor(ageDays: number) {
  for (const stage of WARMUP_SCHEDULE) {
    if (ageDays >= stage.fromDay && (stage.toDay === null || ageDays <= stage.toDay)) return stage;
  }
  return WARMUP_SCHEDULE[WARMUP_SCHEDULE.length - 1] ?? WARMUP_SCHEDULE[0];
}

export function computeLimits(ageDays: number): Limits {
  const stage = stageFor(ageDays);
  const fraction = stage.messagesPerDay / CEILING.messagesPerDay;
  const scaled = (ceiling: number) =>
    Math.max(Math.ceil(ceiling * FLOOR_FRACTION), Math.round(ceiling * fraction));
  return {
    messagesPerDay: stage.messagesPerDay,
    coldOutreachPerDay: stage.firstContactPerDay,
    messagesPerHour: Math.round(stage.messagesPerDay / 8),
    messagesPerMinute: scaled(CEILING.messagesPerMinute),
    queueLength: scaled(CEILING.queueLength),
  };
}

export interface SendSnapshot {
  now: number;
  ageDays: number;
  recipientClass: SendClass;
  /** Creation times (ms) of outbound messages in the last 25 hours that did not fail, oldest first. */
  outbound: Array<{ at: number; sendClass: string | null; chatId: string; fingerprint: string | null }>;
  queued: number;
  chatId: string;
  fingerprint: string;
}

export type Verdict =
  | { ok: true }
  | {
      ok: false;
      code: 'send_limit_reached' | 'cold_outreach_blocked' | 'duplicate_message';
      message: string;
      retryAfterSeconds: number;
    };

export function describeWait(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 90) return `${minutes} minutes`;
  return `${Math.ceil(minutes / 60)} hours`;
}

function refuse(
  code: 'send_limit_reached' | 'cold_outreach_blocked' | 'duplicate_message',
  message: string,
  waitMs: number,
): Verdict {
  const retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1000));
  return { ok: false, code, message: `${message} Try again in ${describeWait(retryAfterSeconds)}.`, retryAfterSeconds };
}

/** When one more slot opens up in a sliding window. */
function waitForSlot(times: number[], windowMs: number, limit: number, now: number): number {
  const inside = times.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  const index = inside.length - limit;
  const anchor = inside[Math.max(0, index)] ?? now;
  return Math.max(1000, anchor + windowMs - now);
}

/** Decides whether a message may be queued now. Pure: all the facts come in the snapshot. */
export function evaluateSend(s: SendSnapshot): Verdict {
  const limits = computeLimits(s.ageDays);
  const times = s.outbound.map((row) => row.at);
  const inWindow = (windowMs: number) => times.filter((t) => s.now - t < windowMs).length;
  const cold = s.outbound.filter((row) => row.sendClass === 'first');

  if (s.recipientClass === 'first') {
    const earlier = s.outbound.find(
      (row) => row.chatId === s.chatId && s.now - row.at < AWAITING_REPLY_MS,
    );
    if (earlier) {
      return {
        ok: false,
        code: 'cold_outreach_blocked',
        message:
          'This number has not replied to your earlier message yet. A second message to someone who has not answered is a common reason for restrictions, so it is refused until they reply. Replies to people who messaged you are never affected.',
        retryAfterSeconds: 0,
      };
    }
  }

  const minute = inWindow(60_000);
  if (minute >= limits.messagesPerMinute) {
    return refuse(
      'send_limit_reached',
      `Limit reached: ${limits.messagesPerMinute} messages per minute for this session.`,
      waitForSlot(times, 60_000, limits.messagesPerMinute, s.now),
    );
  }
  const hour = inWindow(HOUR);
  if (hour >= limits.messagesPerHour) {
    return refuse(
      'send_limit_reached',
      `Limit reached: ${limits.messagesPerHour} messages per hour for this session.`,
      waitForSlot(times, HOUR, limits.messagesPerHour, s.now),
    );
  }
  const day = inWindow(DAY);
  if (day >= limits.messagesPerDay) {
    return refuse(
      'send_limit_reached',
      `Limit reached: ${limits.messagesPerDay} messages per day for this session. A number that was linked recently has a lower limit that grows each week.`,
      waitForSlot(times, DAY, limits.messagesPerDay, s.now),
    );
  }
  if (s.recipientClass === 'first') {
    const coldToday = cold.filter((row) => s.now - row.at < DAY).map((row) => row.at);
    if (coldToday.length >= limits.coldOutreachPerDay) {
      return refuse(
        'send_limit_reached',
        `Limit reached: ${limits.coldOutreachPerDay} messages per day to people who have not written to you first. Replies are not affected.`,
        waitForSlot(coldToday, DAY, limits.coldOutreachPerDay, s.now),
      );
    }
  }
  if (s.queued >= limits.queueLength) {
    return refuse(
      'send_limit_reached',
      `The send queue for this session is full (${limits.queueLength} waiting).`,
      30_000,
    );
  }

  const duplicate = s.outbound.find(
    (row) => row.chatId === s.chatId && row.fingerprint === s.fingerprint && s.now - row.at < DUPLICATE_WINDOW_MS,
  );
  if (duplicate) {
    return refuse(
      'duplicate_message',
      'The same message was already sent to this recipient within the last minute.',
      DUPLICATE_WINDOW_MS - (s.now - duplicate.at),
    );
  }
  if (s.recipientClass === 'first') {
    const same = s.outbound.filter(
      (row) =>
        row.sendClass === 'first' &&
        row.fingerprint === s.fingerprint &&
        row.chatId !== s.chatId &&
        s.now - row.at < BULK_WINDOW_MS,
    );
    const recipients = new Set(same.map((row) => row.chatId));
    if (recipients.size >= BULK_MAX_RECIPIENTS) {
      const oldest = Math.min(...same.map((row) => row.at));
      return refuse(
        'cold_outreach_blocked',
        `The same message was already sent to ${recipients.size} different new contacts within the last hour. Identical text to many people who have not written to you is a common reason for restrictions. Change the text or wait.`,
        oldest + BULK_WINDOW_MS - s.now,
      );
    }
  }
  return { ok: true };
}

export function gapRange(sendClass: SendClass): readonly [number, number] {
  return GAPS[sendClass];
}

export function randomGapMs(sendClass: SendClass, random: () => number = Math.random): number {
  const [low, high] = GAPS[sendClass];
  return Math.round(low + random() * (high - low));
}
