/**
 * Keeps Signal session material out of the logs.
 *
 * The Signal library under the WhatsApp library writes straight to the console. Its messages
 * print whole session objects with private keys. This filter wraps console.log, info, warn and
 * error and drops those calls. Everything else, including this application's own lines, passes
 * through unchanged.
 */

const KNOWN_PREFIXES = [
  'Closing session:',
  'Opening session:',
  'Removing old closed session:',
  'Migrating session to:',
  'Session already closed',
  'Session already open',
  'Decrypted message with closed session.',
  'Failed to decrypt message with any known session',
  'Closing open session in favor of incoming prekey bundle',
  'V1 session storage migration error',
];

const SESSION_FIELDS = [
  '_chains',
  'currentRatchet',
  'indexInfo',
  'pendingPreKey',
  '_sessions',
  'ephemeralKeyPair',
  'rootKey',
  'lastRemoteEphemeralKey',
];
const SESSION_CLASSES = new Set(['SessionEntry', 'SessionRecord']);

export function looksLikeSession(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== 'object' || depth > 3) return false;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return false;
  const name = (value as { constructor?: { name?: string } }).constructor?.name ?? '';
  if (SESSION_CLASSES.has(name)) return true;
  let keys: string[];
  try {
    keys = Object.keys(value);
  } catch {
    return false;
  }
  if (keys.some((key) => SESSION_FIELDS.includes(key))) return true;
  if (Array.isArray(value) && value.length > 20) return false;
  for (const key of keys) {
    let child: unknown;
    try {
      child = (value as Record<string, unknown>)[key];
    } catch {
      continue;
    }
    if (looksLikeSession(child, depth + 1)) return true;
  }
  return false;
}

/** A short safe description when the call must be dropped, otherwise null. */
export function dropVerdict(args: unknown[]): string | null {
  const first = args[0];
  if (typeof first === 'string' && KNOWN_PREFIXES.some((prefix) => first.startsWith(prefix))) {
    return (first.split('\n')[0] ?? '').slice(0, 80);
  }
  for (const arg of args) {
    if (looksLikeSession(arg))
      return typeof first === 'string' ? first.slice(0, 80) : 'session object';
  }
  return null;
}

const METHODS = ['log', 'info', 'warn', 'error'] as const;
type Method = (typeof METHODS)[number];
type ConsoleLike = Record<Method, (...args: unknown[]) => void>;

let installedOn: ConsoleLike | null = null;

/** Installs the filter once. Call it when the worker starts. */
export function installConsoleFilter(
  target: ConsoleLike = console as unknown as ConsoleLike,
): void {
  if (installedOn === target) return;
  const debug = (process.env['LOG_LEVEL'] ?? '').toLowerCase() === 'debug';
  const original = { ...target };
  for (const method of METHODS) {
    const next = original[method];
    target[method] = function (this: unknown, ...args: unknown[]) {
      let why: string | null = null;
      try {
        why = dropVerdict(args);
      } catch {
        why = null;
      }
      if (why === null) return next.apply(this, args);
      if (debug) original.log.call(target, `[signal] ${why} (session details withheld)`);
      return undefined;
    };
  }
  installedOn = target;
}
