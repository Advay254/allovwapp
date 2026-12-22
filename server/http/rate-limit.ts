import type { FastifyReply } from 'fastify';
import { AppError } from '../lib/app-error.js';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

const WINDOW_MS = 60_000;
const MAX_BUCKETS = 50_000;

/**
 * A fixed window counter in memory. Counters belong to this process, so with several instances
 * each one counts on its own. Expired counters are dropped as new ones arrive and on a timer.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly sweeper: NodeJS.Timeout;

  constructor() {
    this.sweeper = setInterval(() => this.sweep(), WINDOW_MS);
    this.sweeper.unref();
  }

  hit(key: string, limit: number, now = Date.now()): RateResult {
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (this.buckets.size >= MAX_BUCKETS) this.sweep(now);
      if (this.buckets.size >= MAX_BUCKETS) this.buckets.clear();
      bucket = { count: 0, resetAt: now + WINDOW_MS };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return {
      allowed: bucket.count <= limit,
      limit,
      remaining: Math.max(0, limit - bucket.count),
      resetSeconds,
    };
  }

  sweep(now = Date.now()): void {
    for (const [key, bucket] of this.buckets) if (bucket.resetAt <= now) this.buckets.delete(key);
  }

  stop(): void {
    clearInterval(this.sweeper);
  }
}

export const limiter = new RateLimiter();

/** Adds the standard headers, and throws the stable 429 answer when the limit is used up. */
export function enforce(reply: FastifyReply, result: RateResult): void {
  reply.header('RateLimit-Limit', String(result.limit));
  reply.header('RateLimit-Remaining', String(result.remaining));
  reply.header('RateLimit-Reset', String(result.resetSeconds));
  if (!result.allowed) {
    throw new AppError('rate_limited', {
      message: `Too many requests. Slow down and try again in ${result.resetSeconds} seconds.`,
      headers: { 'Retry-After': String(result.resetSeconds) },
    });
  }
}
