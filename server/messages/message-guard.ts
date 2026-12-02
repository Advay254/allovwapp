import { createHash } from 'node:crypto';
import type { Settings } from '@allov/shared';
import { AppError } from '../lib/app-error.js';

/**
 * Two rules that protect the number from copy and paste floods. Both live in memory with a time
 * limit and are never written to the database. With several instances each one keeps its own.
 *
 * Duplicate guard: the same content to the same person inside the window is refused.
 * Bulk rule: the same content to too many different people inside the window is refused.
 *
 * Ported from the older gateway (safety/index.js, rules duplicate_message and
 * identical_bulk_message). The old values were 60 seconds, 5 people and one hour. They are the
 * defaults here and can be changed in Settings.
 */

const MAX_KEYS = 20_000;

export interface Content {
  type: string;
  text?: string | undefined;
  caption?: string | undefined;
  mediaRef?: string | undefined;
  data?: Buffer | undefined;
  extra?: string | undefined;
}

/** A stable fingerprint of what is being sent. Text is normalized so spacing does not hide a repeat. */
export function fingerprint(content: Content): string {
  const hash = createHash('sha256');
  const normalize = (value: string | undefined) =>
    (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  hash.update(content.type);
  hash.update('\u0000');
  hash.update(normalize(content.text));
  hash.update('\u0000');
  hash.update(normalize(content.caption));
  hash.update('\u0000');
  hash.update(content.mediaRef ?? '');
  hash.update('\u0000');
  if (content.data) hash.update(createHash('sha256').update(content.data).digest());
  hash.update('\u0000');
  hash.update(content.extra ?? '');
  return hash.digest('hex');
}

function describe(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes < 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
}

export class MessageGuard {
  private readonly seen = new Map<string, number>();
  private readonly bulk = new Map<string, Map<string, number>>();

  /**
   * Checks and records in one step, so two requests arriving together cannot both pass.
   * Throws AppError with the rule that fired.
   */
  admit(
    sessionId: string,
    chatId: string,
    contentKey: string,
    rules: Settings['messaging'],
    now = Date.now(),
  ): void {
    this.sweep(now);
    const duplicateMs = rules.duplicateWindowSeconds * 1000;
    if (duplicateMs > 0) {
      const key = `${sessionId}|${chatId}|${contentKey}`;
      const last = this.seen.get(key);
      if (last !== undefined && now - last < duplicateMs) {
        const wait = Math.max(1, Math.ceil((duplicateMs - (now - last)) / 1000));
        throw new AppError('duplicate_message', {
          message: `Rule duplicate_message: the same message was already sent to this person in the last ${describe(rules.duplicateWindowSeconds)}. Try again in ${describe(wait)}, or change the content.`,
          headers: { 'Retry-After': String(wait) },
        });
      }
    }
    if (rules.bulkEnabled) {
      const windowMs = rules.bulkWindowMinutes * 60_000;
      const group = this.bulk.get(`${sessionId}|${contentKey}`);
      if (group) {
        for (const [recipient, at] of group) if (now - at >= windowMs) group.delete(recipient);
        if (!group.has(chatId) && group.size >= rules.bulkMaxRecipients) {
          const oldest = Math.min(...group.values());
          const wait = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
          throw new AppError('bulk_message_blocked', {
            message: `Rule bulk_message: the same content already went to ${group.size} different people in the last ${describe(rules.bulkWindowMinutes * 60)}. Change the content or try again in ${describe(wait)}.`,
            headers: { 'Retry-After': String(wait) },
          });
        }
      }
    }
    // Everything passed, so the message now counts.
    if (duplicateMs > 0) this.seen.set(`${sessionId}|${chatId}|${contentKey}`, now);
    if (rules.bulkEnabled) {
      const key = `${sessionId}|${contentKey}`;
      let group = this.bulk.get(key);
      if (!group) {
        group = new Map();
        this.bulk.set(key, group);
      }
      group.set(chatId, now);
    }
  }

  /** Takes a recorded send back, for example when saving the message failed afterwards. */
  release(sessionId: string, chatId: string, contentKey: string): void {
    this.seen.delete(`${sessionId}|${chatId}|${contentKey}`);
    this.bulk.get(`${sessionId}|${contentKey}`)?.delete(chatId);
  }

  private sweep(now: number): void {
    if (this.seen.size < MAX_KEYS && this.bulk.size < MAX_KEYS) return;
    // The longest window an operator can set is a day, so older records can never matter.
    for (const [key, at] of this.seen) if (now - at > 86_400_000) this.seen.delete(key);
    for (const [key, group] of this.bulk) {
      for (const [recipient, at] of group) if (now - at > 86_400_000) group.delete(recipient);
      if (group.size === 0) this.bulk.delete(key);
    }
    if (this.seen.size >= MAX_KEYS) this.seen.clear();
    if (this.bulk.size >= MAX_KEYS) this.bulk.clear();
  }
}

export const messageGuard = new MessageGuard();
