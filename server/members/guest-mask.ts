/** Placeholder sent instead of a real value. The real data never leaves the server for a guest. */
export const MASK = '\u2022\u2022\u2022\u2022\u2022\u2022';

/** Field names whose string values are hidden from guests. Usernames, counts, statuses and names of sessions and flows stay. */
const HIDDEN =
  /^(phone|phoneNumber|jid|lid|chatId|canonicalId|sender|senderJid|senderName|pushName|savedName|groupSubject|text|caption|body|url|downloadUrl|mediaUrl|mediaKey|storageKey|mediaFilename|fileName|secret|secrets|prefix|ip|userAgent|lastText|error|reason|payload|recipient|to|address|email|value|apiKey|token|code)$/i;

/** Walks a JSON value and replaces hidden strings. Objects that had something hidden get `masked: true`. */
export function maskForGuest(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskForGuest);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  let hid = false;
  for (const [key, item] of Object.entries(value)) {
    if (HIDDEN.test(key) && item !== null && item !== undefined && item !== '') {
      out[key] =
        typeof item === 'string' ? MASK : item === false || typeof item === 'number' ? item : null;
      hid = true;
    } else {
      out[key] = maskForGuest(item);
    }
  }
  if (hid) out['masked'] = true;
  return out;
}

/** Paths a guest never reaches, even to read: credentials, people, exports, live streams and files. */
const GUEST_DENIED =
  /\/(members|keys|api-keys|settings|events|export|exports|download|downloads|media|file|files|qr|pairing|challenge|audit|webhooks|webhooks\/[^/]+\/test|auth\/(confirm|password))(\/|$|\?)/i;

export function guestMayCall(method: string, path: string): boolean {
  // Signing out is the one thing a guest may send.
  if (method === 'POST' && path === '/api/v1/auth/logout') return true;
  return method === 'GET' && !GUEST_DENIED.test(path);
}
