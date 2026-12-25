import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../lib/context.js';
import { TEST_DB, startFresh, stop } from './helpers.js';

const DUMMY = '00000000-0000-4000-8000-000000000000';
const TABLE = new URL('../../docs/ROUTES.md', import.meta.url);
const SRC = new URL('..', import.meta.url).pathname;
let counter = 1000;

/** Anyone may call these without signing in. */
const PUBLIC = new Set([
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/guest',
  'GET /health',
  'GET /openapi.json',
  'GET /api/v1/openapi.json',
  'GET /docs',
  'GET /docs.css',
  'GET /docs.js',
  'GET /llms.txt',
  'GET /robots.txt',
  'GET /sitemap.xml',
  'GET /',
  'POST /hooks/flows/:id/:token',
  // A signed media link: the signature and expiry are the permission.
  'GET /files/messages/:id',
  // MCP takes POST with a key. Other methods are answered 405 before any sign in.
  'GET /mcp',
  'DELETE /mcp',
]);
const isShell = (key: string) => /^GET \/(app|guest)(\/|$)/.test(key);
/** Own account actions: any signed-in person, including a read only member or guest. */
const OWN_ACCOUNT = new Set([
  'POST /api/v1/auth/logout',
  'POST /api/v1/auth/password',
  'POST /api/v1/auth/confirm',
  'DELETE /api/v1/auth/sessions',
  'DELETE /api/v1/auth/sessions/:id',
]);

/** What each helper means. A route handler must call one of these (or be listed above). */
const MARKERS: [RegExp, string][] = [
  [/\/\/ rule: ([^\n]+)/, 'rule noted in the code'],
  [/\bmanager\(/, 'owner or admin'],
  [/role !== 'owner' && [\w.]*role !== 'admin'/, 'owner or admin'],
  [/\bwriter\(/, 'write: developer, admin or owner'],
  [/\breader\(/, 'read: any signed-in role'],
  [/\bsettingsOwner\(|requireOwner\(/, 'owner'],
  [/\brequireUserWriter\(/, 'developer, admin or owner (signed-in person)'],
  [
    /\bauthorize\(\s*\w+,\s*'([\w:]+)',\s*true\s*\)/,
    'write: developer, admin or owner (or a key with the scope)',
  ],
  [
    /\bauthorize\(\s*\w+,\s*'([\w:]+)',\s*false\s*\)/,
    'read: any signed-in role (or a key with the scope)',
  ],
  [/\bcanWrite\(/, 'write: developer, admin or owner'],
  [
    /\brequireSettingsRole\(/,
    'depends on the setting: security, storage, AI and MCP owner only; sending rules, retention, flows and tools owner or admin; flow secrets any writer',
  ],
  [/\brequireConfirmation\(/, 'owner or admin, with the password confirmation'],
  [/\brequireKeyConfirmation\(/, 'or a key that sends ?confirm=<id>'],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'test' || name === 'node_modules' || name === 'dist') return [];
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

/** Every route written in the source, with the text of its handler. */
function sourceRoutes(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    const starts = [...text.matchAll(/\.(get|post|put|patch|delete)\(\s*['`]([/][^'`]*)['`]/g)];
    starts.forEach((match, i) => {
      const block = text.slice(match.index, starts[i + 1]?.index ?? text.length);
      const path = match[2] ?? '';
      const variant = /\$\{[^}]*'(\w+)'\s*:\s*'(\w+)'/.exec(block.slice(0, 200));
      const name = `${(match[1] ?? '').toUpperCase()}`;
      if (variant && path.includes('${')) {
        found.set(`${name} ${path.replace(/\$\{.*$/, '')}${variant[1]}`, block);
        found.set(`${name} ${path.replace(/\$\{.*$/, '')}${variant[2]}`, block);
      } else found.set(`${name} ${path}`, block);
    });
  }
  return found;
}

function routesOf(app: FastifyInstance): string[] {
  const found: string[] = [];
  const stack: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const match = /^([│ ]*)(?:[├└]── )(.+?)(?: \(([A-Z, ]+)\))?$/.exec(line);
    if (!match) continue;
    const depth = (match[1] ?? '').length / 4;
    stack.length = depth;
    stack[depth] = match[2] ?? '';
    for (const method of (match[3] ?? '').split(', ').filter((m) => m && m !== 'HEAD')) {
      found.push(`${method} /${stack.join('').replace(/^\//, '')}`);
    }
  }
  return [...new Set(found)].sort(
    (a, b) => a.slice(a.indexOf(' ')).localeCompare(b.slice(b.indexOf(' '))) || a.localeCompare(b),
  );
}

const suite = TEST_DB ? describe : describe.skip;

suite('every route has an explicit permission (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let keys: string[] = [];
  const anonymous = new Map<string, string>();
  const rule = new Map<string, string>();
  const missing: string[] = [];

  beforeAll(async () => {
    ({ ctx, app } = await startFresh());
    keys = routesOf(app);
    const source = sourceRoutes();
    for (const key of keys) {
      const [method, path = ''] = key.split(' ') as [string, string];
      const url = path.replace(/:\w+/g, DUMMY).replace(/\*/g, 'x');
      const call = app.inject({
        method: method as 'GET',
        url,
        remoteAddress: `10.${(counter >> 16) & 255}.${(counter >> 8) & 255}.${++counter & 255}`,
        ...(method === 'GET' || method === 'DELETE' ? {} : { payload: {} }),
      });
      const res = await Promise.race([
        call,
        new Promise<null>((r) => setTimeout(() => r(null), 2500)),
      ]);
      anonymous.set(key, res === null ? 'streams' : String(res.statusCode));
      // The route as written in the source has no /api/v1 in front of it.
      const written = `${method} ${path.replace(/^\/api\/v1/, '') || '/'}`;
      const block = source.get(written) ?? source.get(key);
      if (key === 'POST /mcp')
        rule.set(key, 'API key only; every tool call is checked like the route it calls');
      else if (PUBLIC.has(key) || isShell(key)) rule.set(key, 'public');
      else if (OWN_ACCOUNT.has(key)) rule.set(key, 'own account: any signed-in role');
      else if (!block) {
        rule.set(key, 'no source found');
        missing.push(`${key} (no source found)`);
      } else {
        const hits = MARKERS.filter(([re]) => re.test(block)).map(([, text]) => text);
        if (hits.length > 0) rule.set(key, [...new Set(hits)].join('; '));
        else if (method === 'GET') rule.set(key, 'signed in (read)');
        else {
          rule.set(key, 'NO RULE');
          missing.push(`${key} has no permission check`);
        }
      }
    }
  }, 900_000);
  afterAll(() => stop(ctx, app));

  it('has found the routes', () => expect(keys.length).toBeGreaterThan(120));

  it('a stranger is refused on every route that is not on the public list', () => {
    const open = keys
      .filter((k) => anonymous.get(k) !== '401' && !PUBLIC.has(k) && !isShell(k))
      .map((k) => `${k} answered ${anonymous.get(k)}`);
    expect(open).toEqual([]);
  });

  it('every route that changes something checks a role, or is an own account action', () => {
    expect(missing).toEqual([]);
  });

  it('a guest can only read, because the shared sign-in check refuses every other method', () => {
    const body = readFileSync(join(SRC, 'members/guest-mask.ts'), 'utf8');
    expect(body).toMatch(/return method === 'GET'/);
  });

  it('matches docs/ROUTES.md, so a new route or a changed rule has to be reviewed', () => {
    const rows = keys.map(
      (k) => `| \`${k}\` | ${PUBLIC.has(k) || isShell(k) ? 'no' : 'yes'} | ${rule.get(k)} |`,
    );
    const head =
      '# Route permissions\n\nEvery route, whether it needs a sign in, and the rule its handler applies. A guest is refused on every method except reading by the shared sign-in check, whatever the rule says. The role names are explained in [ROLES.md](ROLES.md). Produced by `server/test/route-permissions.test.ts`; after you add or change a route, run the tests with `WRITE_ROUTE_TABLE=1` and review the diff.\n\n| Route | Needs sign in | Rule |\n| --- | --- | --- |\n';
    const table = `${head}${rows.join('\n')}\n`;
    if (process.env['WRITE_ROUTE_TABLE'] === '1') writeFileSync(TABLE, table);
    expect(readFileSync(TABLE, 'utf8')).toBe(table);
  });
});
