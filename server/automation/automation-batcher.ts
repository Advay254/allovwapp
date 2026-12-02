/**
 * Groups quick, consecutive text messages from one person into a single webhook event, so a bot
 * answers once instead of once per line. Ported from the older gateway (batching/core.js).
 *
 * One batch per chat. The first message starts it and every new message restarts the quiet timer,
 * but a batch is always delivered no later than the maximum hold after its first message.
 * Batches live in memory only. The clock and timers are passed in, so the rules are testable.
 */

export interface BatchItem {
  id: string;
  text: string;
  timestamp: string;
  quotedId: string | null;
  /** The full data of that single message event. The batch reuses the last one. */
  payload: Record<string, unknown>;
}

export interface BatchLimits {
  quietMs: number;
  holdMs: number;
}

interface Batch {
  key: string;
  items: BatchItem[];
  startedAt: number;
  timer: NodeJS.Timeout | null;
  deliver: (data: Record<string, unknown>) => void;
}

const UNFINISHED = /(?:[,:;…]|\.{2,}|(?:^|\s)(?:and|but|or|so|because))$/i;
const FINISHED = /[.?!]["'”’)\]]*$/;
const FINISHED_FACTOR = 0.6;
const FINISHED_MIN_MS = 2000;
const UNFINISHED_FACTOR = 1.5;

/** How long to wait after this text. An unfinished sentence waits longer, a finished one shorter. */
export function waitFor(text: string, quietMs: number): number {
  const trimmed = text.trim();
  if (UNFINISHED.test(trimmed)) return Math.round(quietMs * UNFINISHED_FACTOR);
  if (FINISHED.test(trimmed))
    return Math.max(FINISHED_MIN_MS, Math.round(quietMs * FINISHED_FACTOR));
  return quietMs;
}

export class Batcher {
  private readonly batches = new Map<string, Batch>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly setTimer: (fn: () => void, ms: number) => NodeJS.Timeout = setTimeout,
    private readonly clearTimer: (timer: NodeJS.Timeout) => void = clearTimeout,
  ) {}

  add(
    key: string,
    item: BatchItem,
    limits: BatchLimits,
    deliver: (data: Record<string, unknown>) => void,
  ): void {
    let batch = this.batches.get(key);
    if (!batch) {
      batch = { key, items: [], startedAt: this.now(), timer: null, deliver };
      this.batches.set(key, batch);
    }
    batch.deliver = deliver;
    batch.items.push(item);
    const left = limits.holdMs - (this.now() - batch.startedAt);
    if (left <= 0) {
      this.flush(key);
      return;
    }
    if (batch.timer) this.clearTimer(batch.timer);
    const wait = waitFor(item.text, limits.quietMs);
    const timer = this.setTimer(() => this.flush(key), Math.max(0, Math.min(wait, left)));
    timer.unref?.();
    batch.timer = timer;
  }

  /** Delivers one chat's batch now. True when something was delivered. */
  flush(key: string): boolean {
    const batch = this.batches.get(key);
    if (!batch) return false;
    this.batches.delete(key);
    if (batch.timer) this.clearTimer(batch.timer);
    const last = batch.items[batch.items.length - 1];
    if (!last) return false;
    const quoted = [...batch.items].reverse().find((item) => item.quotedId)?.quotedId ?? null;
    const data: Record<string, unknown> = {
      ...last.payload,
      text: batch.items.map((item) => item.text).join('\n'),
      ...(quoted ? { quotedProviderId: quoted } : {}),
      batch: {
        count: batch.items.length,
        firstTimestamp: batch.items[0]?.timestamp ?? last.timestamp,
        lastTimestamp: last.timestamp,
        waitedMs: Math.max(0, this.now() - batch.startedAt),
        items: batch.items.map((item) => ({
          id: item.id,
          text: item.text,
          timestamp: item.timestamp,
        })),
      },
    };
    try {
      batch.deliver(data);
    } catch {
      /* A failing delivery must never break message handling. */
    }
    return true;
  }

  /** Throws away one chat's pending batch without delivering it. */
  discard(key: string): boolean {
    const batch = this.batches.get(key);
    if (!batch) return false;
    this.batches.delete(key);
    if (batch.timer) this.clearTimer(batch.timer);
    return true;
  }

  flushAll(): number {
    let delivered = 0;
    for (const key of [...this.batches.keys()]) if (this.flush(key)) delivered += 1;
    return delivered;
  }

  has(key: string): boolean {
    return this.batches.has(key);
  }
}
