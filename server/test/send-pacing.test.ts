import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '@allov/shared';
import { pacingFor, waitFor, warmupCap } from '../messages/send-pacing.js';

const rules = SETTINGS_DEFAULTS.messaging;
const calm = { minute: 0, hour: 0, day: 0, recentSent: 0, recentFailed: 0 };

describe('send pacing', () => {
  it('uses the defaults the spec asks for', () => {
    expect([rules.perMinuteCap, rules.perHourCap, rules.perDayCap]).toEqual([15, 200, 1000]);
    expect([rules.warmupStartCap, rules.warmupDays]).toEqual([50, 14]);
  });
  it('rises linearly during warm-up and ends at the normal cap', () => {
    expect(warmupCap(50, 14, 1000, 0)).toBe(50);
    expect(warmupCap(50, 14, 1000, 7)).toBe(525);
    expect(warmupCap(50, 14, 1000, 14)).toBe(1000);
  });
  it('queues over a cap and names the window', () => {
    const caps = pacingFor(rules, calm, null).caps;
    expect(waitFor({ ...calm, minute: 15 }, caps)?.window).toBe('minute');
    expect(waitFor({ ...calm, hour: 200 }, caps)?.window).toBe('hour');
    expect(waitFor({ ...calm, day: 1000 }, caps)?.window).toBe('day');
    expect(waitFor({ ...calm, day: 999 }, caps)).toBeNull();
  });
  it('applies the warm-up cap to the day', () => {
    expect(pacingFor(rules, calm, 0).caps.day).toBe(50);
  });
  it('doubles gaps and halves caps when failures cross the threshold, and not before', () => {
    const few = pacingFor(rules, { ...calm, recentSent: 3, recentFailed: 3 }, null);
    expect(few.slowedDown).toBe(false);
    const bad = pacingFor(rules, { ...calm, recentSent: 10, recentFailed: 5 }, null);
    expect(bad).toMatchObject({ slowedDown: true, gapFactor: 2 });
    expect(bad.caps).toEqual({ minute: 7, hour: 100, day: 500 });
    expect(
      pacingFor(
        { ...rules, slowdownEnabled: false },
        { ...calm, recentSent: 1, recentFailed: 50 },
        null,
      ).slowedDown,
    ).toBe(false);
  });
});
