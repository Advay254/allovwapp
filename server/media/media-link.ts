import { createHmac } from 'node:crypto';
import { MEDIA_LINK_MARK, MEDIA_LINK_SECONDS } from '@allov/shared';
import type { AppConfig } from '../config/index.js';
import { safeEqual } from '../lib/crypto.js';
import type { TriggerData } from '../flows/flow-types.js';

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SIGNATURE = /ml1_[A-Za-z0-9_-]+/g;

/** The signature covers one message and one expiry time. Its key is derived, never the raw secret. */
function sign(secret: string, messageId: string, exp: number): string {
  const key = createHmac('sha256', secret).update('allov:media-link:v1').digest();
  const mac = createHmac('sha256', key).update(`${messageId}.${exp}`).digest('base64url');
  return `${MEDIA_LINK_MARK}${mac}`;
}

/** A download address for one file that works without a login until it expires. */
export function mediaLink(
  config: AppConfig,
  messageId: string,
  now = Date.now(),
): { url: string; expiresAt: string } {
  const exp = Math.floor(now / 1000) + MEDIA_LINK_SECONDS;
  const sig = sign(config.encryptionKey, messageId, exp);
  return {
    url: `${config.baseUrl}/files/messages/${messageId}?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function validMediaLink(
  config: AppConfig,
  messageId: string,
  exp: unknown,
  sig: unknown,
  now = Date.now(),
): boolean {
  if (!UUID.test(messageId) || typeof exp !== 'string' || typeof sig !== 'string') return false;
  if (!/^\d{1,12}$/.test(exp) || Number(exp) * 1000 <= now) return false;
  return safeEqual(sig, sign(config.encryptionKey, messageId, Number(exp)));
}

/** Hides link signatures in anything that is about to be stored. */
export function scrubMediaLinks<T>(value: T): T {
  if (typeof value === 'string') return value.replace(SIGNATURE, '[redacted]') as T;
  if (Array.isArray(value)) return value.map((item) => scrubMediaLinks(item)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubMediaLinks(v)])) as T;
  }
  return value;
}

/**
 * Adds {{trigger.mediaUrl}} to a New message trigger. It is made when the run starts, so the ten
 * minutes are not spent in the queue and the link is never part of the queued job.
 */
export function withMediaUrl(config: AppConfig, trigger: TriggerData): TriggerData {
  if (trigger.type !== 'trigger.message') return trigger;
  const id = String(trigger.data['messageId'] ?? '');
  const hasFile = Boolean(trigger.data['media']) && UUID.test(id);
  return {
    ...trigger,
    data: { ...trigger.data, mediaUrl: hasFile ? mediaLink(config, id).url : '' },
  };
}
