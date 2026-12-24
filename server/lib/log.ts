import { pino, type DestinationStream, type Logger, type LoggerOptions } from 'pino';

export type { Logger };

const REDACT_PATHS = [
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'password_hash',
  '*.password_hash',
  'token',
  '*.token',
  'csrfSecret',
  '*.csrfSecret',
  'csrf_secret',
  '*.csrf_secret',
  'databaseUrl',
  '*.databaseUrl',
  'encryptionKey',
  '*.encryptionKey',
  'adminPassword',
  '*.adminPassword',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'res.headers["set-cookie"]',
];

/** Field names whose value is never logged, at any depth. */
const SENSITIVE_KEY =
  /pass(word|phrase)?$|secret|token|key$|api[-_]?key|access[-_]?key|authorization|cookie|csrf|credential|private|signature|confirm|bearer|^code$|encryption|session[-_]?string|pairing/i;

const MAX_DEPTH = 8;

/** Removes secrets that sit inside text: keys, bearer tokens, URL passwords and secret query values. */
export function scrubText(text: string): string {
  return scrubSecrets(text)
    .replace(/\ballov_[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/ml1_[A-Za-z0-9_-]+/g, '[redacted]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[redacted]')
    .replace(
      /([?&](?:token|key|api_?key|code|secret|password|signature|sig)=)[^&\s]+/gi,
      '$1[redacted]',
    );
}

/** A copy of the value with every sensitive field replaced and every string scrubbed. */
export function redactDeep(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH || seen.has(value)) return '[truncated]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1, seen));
  const source: Record<string, unknown> =
    value instanceof Error
      ? { ...value, type: value.name, message: value.message, stack: value.stack }
      : (value as Record<string, unknown>);
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(source)) {
    out[key] =
      SENSITIVE_KEY.test(key) && item !== null && item !== undefined
        ? '[redacted]'
        : redactDeep(item, depth + 1, seen);
  }
  return out;
}

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level,
    base: { service: 'allovwapp' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    formatters: {
      log: (object: Record<string, unknown>) => redactDeep(object) as Record<string, unknown>,
    },
    hooks: {
      logMethod(args, method) {
        const clean = args.map((arg) => (typeof arg === 'string' ? scrubText(arg) : arg));
        method.apply(this, clean as Parameters<typeof method>);
      },
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

/** Removes credentials from anything that looks like scheme://user:password@host. */
export function scrubSecrets(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[redacted]@');
}

export function describeError(err: unknown): { code: string | null; message: string } {
  if (err instanceof Error) {
    const code = (err as Error & { code?: unknown }).code;
    return { code: typeof code === 'string' ? code : null, message: scrubSecrets(err.message) };
  }
  return { code: null, message: scrubSecrets(String(err)) };
}
