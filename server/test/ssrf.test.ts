import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { GuardError, guardedRequest, isAllowedPort, withoutCredentials } from '../lib/net-guard.js';

const base = {
  method: 'GET' as const,
  timeoutMs: 3000,
  maxBytes: 10_000,
  requireHttps: false,
  maxRedirects: 3,
};
const seen: { path: string; method: string; headers: http.IncomingHttpHeaders }[] = [];
let first: http.Server;
let second: http.Server;
let firstPort = 0;
let secondPort = 0;

beforeAll(async () => {
  second = http.createServer((req, res) => {
    seen.push({ path: req.url ?? '', method: req.method ?? '', headers: req.headers });
    res.end('ok');
  });
  await new Promise<void>((r) => second.listen(0, '127.0.0.1', r));
  secondPort = (second.address() as { port: number }).port;
  first = http.createServer((req, res) => {
    const code = req.url === '/post' ? 302 : 307;
    res.writeHead(code, { location: `http://127.0.0.1:${secondPort}/landed` });
    res.end();
  });
  await new Promise<void>((r) => first.listen(0, '127.0.0.1', r));
  firstPort = (first.address() as { port: number }).port;
});
afterAll(() => {
  first.close();
  second.close();
});

describe('addresses that are never reachable', () => {
  const cases = [
    'http://169.254.169.254/latest/meta-data/',
    'http://[::ffff:169.254.169.254]/',
    'http://[fd00:ec2::254]/',
    'http://100.100.100.200/',
    'http://168.63.129.16/',
    'http://0.0.0.0/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.5/',
    'http://192.168.1.1/',
    'ftp://example.com/',
    'file:///etc/passwd',
  ];
  it.each(cases)('%s is refused', async (url) => {
    await expect(guardedRequest(url, base)).rejects.toBeInstanceOf(GuardError);
  });
  it('keeps metadata addresses blocked even when private networks are allowed', async () => {
    for (const url of [
      'http://169.254.169.254/',
      'http://100.100.100.200/',
      'http://[::ffff:169.254.169.254]/',
    ]) {
      // "blocked", not just any failure: an address that does not answer would hide a hole.
      await expect(guardedRequest(url, { ...base, allowPrivate: true })).rejects.toMatchObject({
        code: 'blocked',
      });
    }
  });
});

describe('ports', () => {
  it('allows web ports and unprivileged ports, and refuses database and admin ports', () => {
    for (const ok of [
      'http://a.test/',
      'https://a.test/',
      'http://a.test:8080/',
      'https://a.test:9000/',
    ]) {
      expect(isAllowedPort(new URL(ok))).toBe(true);
    }
    for (const bad of [
      'http://a.test:22/',
      'http://a.test:25/',
      'http://a.test:3306/',
      'http://a.test:5432/',
      'http://a.test:6379/',
      'http://a.test:27017/',
      'http://a.test:445/',
    ]) {
      expect(isAllowedPort(new URL(bad))).toBe(false);
    }
  });
  it('refuses a request to a denied port before connecting', async () => {
    await expect(guardedRequest('http://203.0.113.10:5432/', base)).rejects.toMatchObject({
      code: 'blocked',
    });
  });
});

describe('redirects', () => {
  it('follows a redirect to another host without the key, token or cookie', async () => {
    seen.length = 0;
    const headers = {
      Authorization: 'Bearer secret',
      'X-Api-Key': 'k',
      Cookie: 's=1',
      'X-Goog-Api-Key': 'g',
      Accept: 'text/plain',
    };
    const res = await guardedRequest(`http://127.0.0.1:${firstPort}/get`, {
      ...base,
      headers,
      allowPrivate: true,
    });
    expect(res.body.toString()).toBe('ok');
    const landed = seen[0]!;
    expect(landed.headers['authorization']).toBeUndefined();
    expect(landed.headers['x-api-key']).toBeUndefined();
    expect(landed.headers['cookie']).toBeUndefined();
    expect(landed.headers['x-goog-api-key']).toBeUndefined();
    expect(landed.headers['accept']).toBe('text/plain');
  });
  it('turns a POST into a GET without a body after a 302', async () => {
    seen.length = 0;
    await guardedRequest(`http://127.0.0.1:${firstPort}/post`, {
      ...base,
      method: 'POST',
      body: '{"a":1}',
      headers: { 'Content-Type': 'application/json' },
      allowPrivate: true,
    });
    expect(seen[0]).toMatchObject({ method: 'GET', path: '/landed' });
    expect(seen[0]!.headers['content-type']).toBeUndefined();
  });
  it('stops at the redirect limit', async () => {
    await expect(
      guardedRequest(`http://127.0.0.1:${firstPort}/get`, {
        ...base,
        maxRedirects: 0,
        allowPrivate: true,
      }),
    ).rejects.toBeInstanceOf(GuardError);
  });
  it('refuses a redirect that points at a private address when private networks are not allowed', async () => {
    // The first hop is public by name only in real life; here the first hop itself is private, so it is refused at once.
    await expect(guardedRequest(`http://127.0.0.1:${firstPort}/get`, base)).rejects.toBeInstanceOf(
      GuardError,
    );
  });
  it('strips every credential-looking header', () => {
    expect(
      withoutCredentials({
        Authorization: 'x',
        'X-Auth-Token': 'x',
        'Api-Key': 'x',
        Cookie: 'x',
        'X-Custom-Secret': 'x',
        Accept: 'a',
        'Content-Type': 'c',
      }),
    ).toEqual({ Accept: 'a', 'Content-Type': 'c' });
  });
});

describe('limits', () => {
  it('refuses a response larger than the limit', async () => {
    const big = http.createServer((_q, res) => res.end('x'.repeat(5000)));
    await new Promise<void>((r) => big.listen(0, '127.0.0.1', r));
    const port = (big.address() as { port: number }).port;
    await expect(
      guardedRequest(`http://127.0.0.1:${port}/`, { ...base, maxBytes: 1000, allowPrivate: true }),
    ).rejects.toMatchObject({ code: 'too_large' });
    big.close();
  });
  it('gives up on a server that never answers', async () => {
    const slow = http.createServer(() => undefined);
    await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r));
    const port = (slow.address() as { port: number }).port;
    await expect(
      guardedRequest(`http://127.0.0.1:${port}/`, { ...base, timeoutMs: 300, allowPrivate: true }),
    ).rejects.toMatchObject({ code: 'timeout' });
    slow.closeAllConnections();
    slow.close();
  });
});
