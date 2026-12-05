import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

export type GuardErrorCode = 'invalid' | 'blocked' | 'dns' | 'too_large' | 'timeout' | 'network';

export class GuardError extends Error {
  constructor(
    readonly code: GuardErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'GuardError';
  }
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split('.').map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ? parts
    : null;
}

export function isBlockedIPv4(address: string): boolean {
  const p = ipv4Parts(address);
  if (!p) return true;
  const [a = 0, b = 0, c = 0] = p;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function parseIPv6(input: string): number[] | null {
  let text = (input.split('%')[0] ?? '').toLowerCase();
  if (isIP(text) !== 6) return null;
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (tail) {
    const v4 = ipv4Parts(tail[2] ?? '');
    if (!v4) return null;
    const [w, x, y, z] = v4 as [number, number, number, number];
    text = `${tail[1] ?? ''}${((w << 8) | x).toString(16)}:${((y << 8) | z).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups =
    halves.length === 1 ? head : [...head, ...Array<string>(missing).fill('0'), ...rest];
  const numbers = groups.map((g) => parseInt(g, 16));
  return numbers.length === 8 && numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff)
    ? numbers
    : null;
}

export function isBlockedIPv6(address: string): boolean {
  const g = parseIPv6(address);
  if (!g) return true;
  const [g0 = 0, g1 = 0, , , , g5 = 0, g6 = 0, g7 = 0] = g;
  if (g.slice(0, 5).every((n) => n === 0) && g5 === 0xffff) {
    return isBlockedIPv4(`${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`);
  }
  if ((g0 & 0xe000) !== 0x2000) return true;
  if (g0 === 0x2001 && (g1 === 0x0db8 || g1 === 0x0000)) return true;
  if (g0 === 0x2002 || g0 === 0x3fff) return true;
  return false;
}

/** True for private, loopback, link-local, metadata, multicast and reserved addresses. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isBlockedIPv4(address);
  if (family === 6) return isBlockedIPv6(address);
  return true;
}

export const BLOCKED_MESSAGE =
  'The address points to a private, loopback or internal network, which is not allowed.';

/** Checks the shape of a URL only. It makes no network call. */
export function parseGuardedUrl(raw: string, requireHttps: boolean): URL {
  const text = raw.trim();
  if (!text || text.length > 2048) throw new GuardError('invalid', 'The address is not valid.');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new GuardError('invalid', 'The address is not valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new GuardError('invalid', 'The address must start with http:// or https://.');
  }
  if (requireHttps && url.protocol !== 'https:') {
    throw new GuardError('invalid', 'The address must start with https://.');
  }
  if (url.username || url.password) {
    throw new GuardError('invalid', 'The address must not contain a user name or password.');
  }
  return url;
}

interface Target {
  address: string;
  family: number;
}

/** Never reachable, even when an operator allows a private network: metadata and reserved ranges. */
function isNeverAllowed(address: string): boolean {
  const v4 = ipv4Parts(address.replace(/^::ffff:/i, ''));
  if (v4) {
    const [a = 0, b = 0] = v4;
    return a === 0 || (a === 169 && b === 254) || a >= 224;
  }
  return isIP(address) === 6 && /^(fe80|fd00:ec2|ff)/i.test(address);
}

function blocked(address: string, allowPrivate: boolean): boolean {
  if (!isBlockedAddress(address)) return false;
  return !allowPrivate || isNeverAllowed(address);
}

async function resolveChecked(hostname: string, allowPrivate = false): Promise<Target> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const literal = isIP(host);
  if (literal) {
    if (blocked(host, allowPrivate)) throw new GuardError('blocked', BLOCKED_MESSAGE);
    return { address: host, family: literal };
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new GuardError('dns', 'The host name could not be resolved.');
  }
  const first = records[0];
  if (!first) throw new GuardError('dns', 'The host name could not be resolved.');
  for (const record of records) {
    if (blocked(record.address, allowPrivate)) throw new GuardError('blocked', BLOCKED_MESSAGE);
  }
  return first;
}

/** Validates a URL and resolves its host name. Used before saving an address. */
export async function assertPublicUrl(raw: string, requireHttps: boolean): Promise<URL> {
  const url = parseGuardedUrl(raw, requireHttps);
  await resolveChecked(url.hostname);
  return url;
}

export interface GuardedRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  /** The response body is read up to this size. More than this is an error. */
  maxBytes: number;
  requireHttps: boolean;
  /** How many redirects to follow, each one checked again. 0 follows none. */
  maxRedirects: number;
  /** Lets a private network address through. Metadata and reserved ranges stay blocked. */
  allowPrivate?: boolean;
}

export interface GuardedResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function once(url: URL, target: Target, options: GuardedRequest): Promise<GuardedResponse> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let finished = false;
    const finish = (fn: () => void): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fn();
    };
    const req = lib({
      method: options.method,
      host,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      headers: {
        ...options.headers,
        ...(options.body ? { 'Content-Length': String(Buffer.byteLength(options.body)) } : {}),
      },
      // The address that was checked is the address that is used, so DNS cannot change in between.
      lookup: (_name, lookupOptions, callback) => {
        const done = callback as (
          err: Error | null,
          address: string | Array<{ address: string; family: number }>,
          family?: number,
        ) => void;
        if ((lookupOptions as { all?: boolean }).all) {
          done(null, [{ address: target.address, family: target.family }]);
        } else {
          done(null, target.address, target.family);
        }
      },
      agent: false,
      ...(url.protocol === 'https:' && !isIP(host) ? { servername: host } : {}),
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new GuardError('timeout', 'The request took too long.')));
    }, options.timeoutMs);
    req.on('error', () => finish(() => reject(new GuardError('network', 'The request failed.'))));
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > options.maxBytes) {
          req.destroy();
          finish(() => reject(new GuardError('too_large', 'The response is too large.')));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () =>
        finish(() =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        ),
      );
      res.on('error', () => finish(() => reject(new GuardError('network', 'The request failed.'))));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

/**
 * Makes an HTTP request that cannot reach a private network: every address is checked before
 * connecting, redirects are checked again, and the size and time are limited.
 */
export async function guardedRequest(
  rawUrl: string,
  options: GuardedRequest,
): Promise<GuardedResponse> {
  let url = parseGuardedUrl(rawUrl, options.requireHttps);
  for (let hop = 0; ; hop += 1) {
    const target = await resolveChecked(url.hostname, options.allowPrivate === true);
    const response = await once(url, target, options);
    const location = response.headers['location'];
    if (response.status >= 300 && response.status < 400 && typeof location === 'string') {
      if (hop >= options.maxRedirects) {
        throw new GuardError('network', 'The address redirected too many times.');
      }
      url = parseGuardedUrl(new URL(location, url).href, options.requireHttps);
      continue;
    }
    return response;
  }
}
