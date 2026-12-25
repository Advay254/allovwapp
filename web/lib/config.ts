export interface RuntimeConfig {
  prefix: string;
  guestPath: string;
  version: string;
}

const FALLBACK: RuntimeConfig = { prefix: '/app', guestPath: '/guest', version: '' };
let cached: RuntimeConfig | null = null;

/** Reads the values the server put into the page, so one build works with any ADMIN_PATH. */
export function runtimeConfig(): RuntimeConfig {
  if (cached) return cached;
  try {
    const raw = document.querySelector('meta[name="allov-config"]')?.getAttribute('content');
    const parsed = JSON.parse(raw ?? '{}') as Partial<RuntimeConfig>;
    cached = {
      prefix:
        typeof parsed.prefix === 'string' && parsed.prefix.startsWith('/')
          ? parsed.prefix
          : FALLBACK.prefix,
      guestPath:
        typeof parsed.guestPath === 'string' && parsed.guestPath.startsWith('/')
          ? parsed.guestPath
          : FALLBACK.guestPath,
      version: typeof parsed.version === 'string' ? parsed.version : FALLBACK.version,
    };
  } catch {
    cached = FALLBACK;
  }
  return cached;
}

/** True on the guest dashboard. */
export function isGuestPath(): boolean {
  const { prefix, guestPath } = runtimeConfig();
  return prefix === guestPath;
}
