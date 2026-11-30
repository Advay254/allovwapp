import { createHmac, timingSafeEqual } from 'node:crypto';
import { randomToken } from '../lib/crypto.js';

/** Seconds to wait after the 1st, 2nd, ... 7th failed attempt. The 8th failure ends delivery. */
export const RETRY_DELAYS_SECONDS = [5, 30, 120, 600, 1800, 3600, 7200] as const;

export function newWebhookSecret(): string {
  return `whsec_${randomToken(32)}`;
}

/** The wait before the next attempt, or null once the attempt limit has been used. */
export function nextRetryDelaySeconds(attemptsMade: number, maxAttempts: number): number | null {
  if (attemptsMade >= maxAttempts) return null;
  return RETRY_DELAYS_SECONDS[Math.min(attemptsMade, RETRY_DELAYS_SECONDS.length) - 1] ?? null;
}

function mac(secret: string, timestamp: number, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex');
}

/**
 * Value of the X-Allov-Signature header: "t=<unix seconds>,v1=<hex>". The signature covers
 * "<timestamp>.<raw body>", so a captured request cannot be replayed later with a new timestamp.
 */
export function signWebhook(secret: string, timestampSeconds: number, body: string): string {
  return `t=${timestampSeconds},v1=${mac(secret, timestampSeconds, body)}`;
}

export function verifyWebhookSignature(
  secret: string,
  header: string,
  body: string,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const parts = Object.fromEntries(
    header.split(',').map((piece) => {
      const [key, ...rest] = piece.trim().split('=');
      return [key ?? '', rest.join('=')];
    }),
  ) as Record<string, string>;
  const timestamp = Number(parts['t']);
  const given = parts['v1'];
  if (!Number.isInteger(timestamp) || !given) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = Buffer.from(mac(secret, timestamp, body), 'hex');
  const actual = Buffer.from(given, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
