import type { AllovRole } from '../config/index.js';

/**
 * How often a loop looks at the database when nothing is happening. Every look is sent over the
 * network, so an outside database costs bandwidth around the clock. In one process the API wakes
 * the loops at once, so they can look rarely. Split processes cannot wake each other.
 */
export const idleMs = (role: AllovRole, splitMs: number, oneProcessMs: number): number =>
  role === 'all' ? oneProcessMs : splitMs;
