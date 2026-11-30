import type { Logger } from '../lib/log.js';

// The WhatsApp Web version is read from the small JSON file meant for the purpose, not from the
// library's own helper, which matches a line of source code and can break without a message.
const VERSION_URL =
  'https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json';
const FALLBACK_VERSION: [number, number, number] = [2, 3000, 1015901307];
const CACHE_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

let cached: { value: [number, number, number]; at: number } | null = null;

function isVersion(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.slice(0, 3).every((part) => typeof part === 'number' && Number.isFinite(part))
  );
}

/** Cached for 6 hours. If the fetch fails, the last good value is kept, then the built in one. */
export async function getWhatsAppWebVersion(log: Logger): Promise<[number, number, number]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  try {
    const response = await fetch(VERSION_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as { version?: unknown };
    if (!isVersion(body.version)) throw new Error('unexpected file format');
    const [a, b, c] = body.version;
    cached = { value: [a, b, c], at: Date.now() };
    return cached.value;
  } catch (err) {
    const stale = cached?.value ?? null;
    // Try again in 10 minutes instead of waiting for the full 6 hours.
    if (stale) cached = { value: stale, at: Date.now() - CACHE_MS + RETRY_MS };
    const used = stale ?? FALLBACK_VERSION;
    log.warn(
      { reason: err instanceof Error ? err.message : 'unknown' },
      `Could not fetch the WhatsApp Web version, using ${used.join('.')}`,
    );
    return used;
  }
}
