/**
 * Safe wildcard matching for flows. "*" matches any run of characters, "?" matches one character.
 * There is no backtracking engine: the matcher is iterative and bounded by the length limits
 * below, so a hostile pattern cannot freeze the worker. Matching ignores case.
 */
export const PATTERN_MAX_LENGTH = 200;
export const PATTERN_INPUT_MAX = 2000;

export function wildcardMatch(pattern: string, input: string): boolean {
  if (pattern.length > PATTERN_MAX_LENGTH) return false;
  const p = pattern.toLowerCase();
  const s = input.slice(0, PATTERN_INPUT_MAX).toLowerCase();
  let pi = 0;
  let si = 0;
  let star = -1;
  let mark = 0;
  while (si < s.length) {
    if (pi < p.length && (p[pi] === '?' || p[pi] === s[si])) {
      pi += 1;
      si += 1;
    } else if (pi < p.length && p[pi] === '*') {
      star = pi;
      mark = si;
      pi += 1;
    } else if (star !== -1) {
      pi = star + 1;
      mark += 1;
      si = mark;
    } else {
      return false;
    }
  }
  while (pi < p.length && p[pi] === '*') pi += 1;
  return pi === p.length;
}
