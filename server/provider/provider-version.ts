import type { Logger } from '../lib/log.js';

// The WhatsApp Web version is read from the small JSON file meant for the purpose, not from the
// library's own helper, which matches a line of source code and can break without a message.
const VERSION_URL =
  'https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json';
const CACHE_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

let cached: { value: [number, number, number]; at: number } | null = null;
const rejected = new Set<string>();

/** WhatsApp answered 405 to this version. It is not used again while the process runs. */
export function rejectWhatsAppWebVersion(version: readonly number[]): void {
  rejected.add(version.join('.'));
}

function isVersion(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.slice(0, 3).every((part) => typeof part === 'number' && Number.isFinite(part))
  );
}

/**
 * The published version, cached for 6 hours. The version shipped inside the installed library is
 * used when the fetch fails or when WhatsApp refused the published one.
 */
export async function getWhatsAppWebVersion(
  log: Logger,
  bundled: [number, number, number],
): Promise<[number, number, number]> {
  const pick = (value: [number, number, number]): [number, number, number] =>
    rejected.has(value.join('.')) ? bundled : value;
  if (cached && Date.now() - cached.at < CACHE_MS) return pick(cached.value);
  try {
    const response = await fetch(VERSION_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as { version?: unknown };
    if (!isVersion(body.version)) throw new Error('unexpected file format');
    const [a, b, c] = body.version;
    cached = { value: [a, b, c], at: Date.now() };
  } catch (err) {
    // Try again in 10 minutes instead of waiting for the full 6 hours.
    cached = { value: cached?.value ?? bundled, at: Date.now() - CACHE_MS + RETRY_MS };
    log.warn(
      { reason: err instanceof Error ? err.message : 'unknown' },
      'Could not fetch the WhatsApp Web version',
    );
  }
  return pick(cached.value);
}
