import { describe, expect, it } from 'vitest';
import { checkPlan, REPEAT_MS } from '../statuses/status-schedule.js';

describe('status schedule limits', () => {
  const now = Date.parse('2026-12-26T16:00:00Z');
  const at = (ms: number) => new Date(now + ms);

  it('repeats five minutes after each status expires', () => {
    expect(REPEAT_MS).toBe(24 * 3_600_000 + 5 * 60_000);
  });

  it('keeps every post within 30 days and never repeats for ever', () => {
    expect(() => checkPlan(at(60_000), 30, now)).not.toThrow();
    expect(() => checkPlan(at(2 * 86_400_000), 30, now)).toThrow();
    expect(() => checkPlan(at(31 * 86_400_000), 1, now)).toThrow();
    expect(() => checkPlan(at(-3_600_000), 1, now)).toThrow();
    expect(() => checkPlan(at(60_000), 0, now)).toThrow();
    expect(() => checkPlan(at(60_000), Infinity, now)).toThrow();
  });
});
