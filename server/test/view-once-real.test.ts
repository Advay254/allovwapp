import { execFileSync } from 'node:child_process';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { findUserByUsername } from '../auth/auth-users.js';
import { sessions, viewOnceCaptures } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import { InboundProcessor } from '../messages/message-inbound.js';
import { createProvider, type ProviderConnection } from '../provider/provider-index.js';
import { listWorkspacesForUser } from '../workspaces/workspace-service.js';
import { authed, login, OWNER, TEST_DB, startFresh, stop, type LoginResult } from './helpers.js';

/**
 * The whole path of a view once file with nothing built by hand: a protobuf message, encrypted as
 * WhatsApp does it, through the provider's own upsert handler, the capture, a bucket and the route.
 * Only the socket is stood in for.
 */

const shared = vi.hoisted(() => ({ mediaHost: '', bucketUrl: '', socket: null as unknown }));

vi.mock('../provider/provider-version.js', () => ({
  getWhatsAppWebVersion: async () => [2, 3000, 1],
  rejectWhatsAppWebVersion: () => undefined,
}));
vi.mock('../provider/provider-auth-state.js', () => ({
  loadAuthState: async () => ({ creds: {}, keys: {}, saveCreds: async () => undefined }),
}));
vi.mock('../provider/provider-library.js', async (original) => {
  const real = await original<typeof import('../provider/provider-library.js')>();
  return {
    ...real,
    loadLibrary: async () => {
      const library = await real.loadLibrary();
      return {
        ...library,
        makeCacheableSignalKeyStore: () => ({}),
        makeWASocket: () => shared.socket,
        downloadContentFromMessage: (descriptor: never, type: never) => {
          const download = library.downloadContentFromMessage as unknown as (
            ...args: unknown[]
          ) => unknown;
          return download(descriptor, type, { host: shared.mediaHost });
        },
      };
    },
  };
});
vi.mock('../storage/storage-s3.js', async (original) => {
  const real = await original<typeof import('../storage/storage-s3.js')>();
  return {
    ...real,
    bucketFor: async () =>
      real.makeBucket(
        {
          endpoint: shared.bucketUrl,
          bucket: 'test',
          region: 'auto',
          accessKeyId: 'a',
          publicBaseUrl: '',
        },
        'secret',
        true,
      ),
  };
});

let hasOpenssl = true;
try {
  execFileSync('openssl', ['version'], { stdio: 'ignore' });
} catch {
  hasOpenssl = false;
}
const suite = TEST_DB && hasOpenssl ? describe : describe.skip;

const listen = (server: http.Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)),
  );

suite('view once, real path (real database)', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let owner: LoginResult;
  let session: { id: string; workspaceId: string; name: string; phone: null };
  let conn: ProviderConnection;
  const ev = new EventEmitter();
  const media = new Map<string, Buffer>();
  const stored = new Map<string, Buffer>();
  const folder = mkdtempSync(join(tmpdir(), 'allov-cert-'));
  let whatsapp: https.Server;
  let bucket: http.Server;
  const before = process.env['NODE_TLS_REJECT_UNAUTHORIZED'];

  beforeAll(async () => {
    const key = join(folder, 'key.pem');
    const cert = join(folder, 'cert.pem');
    execFileSync(
      'openssl',
      `req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -keyout ${key} -out ${cert}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    );
    process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
    whatsapp = https.createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (request, response) => {
        const body = media.get((request.url ?? '').split('?')[0] ?? '');
        if (!body) return void response.writeHead(404).end();
        response.writeHead(200).end(body);
      },
    );
    shared.mediaHost = `127.0.0.1:${await listen(whatsapp)}`;
    bucket = http.createServer((request, response) => {
      const path = request.url ?? '';
      if (request.method === 'PUT') {
        const parts: Buffer[] = [];
        request.on('data', (part: Buffer) => parts.push(part));
        request.on('end', () => {
          stored.set(path, Buffer.concat(parts));
          response.end();
        });
        return;
      }
      const body = stored.get(path);
      if (!body) return void response.writeHead(404).end();
      response.writeHead(200, { 'content-length': body.length }).end(body);
    });
    shared.bucketUrl = `http://127.0.0.1:${await listen(bucket)}`;

    ({ ctx, app } = await startFresh());
    const user = await findUserByUsername(ctx.database.db, OWNER.username);
    const workspaceId = (await listWorkspacesForUser(ctx.database.db, user?.id ?? ''))[0]?.id ?? '';
    const [row] = await ctx.database.db
      .insert(sessions)
      .values({ workspaceId, name: 'Main', status: 'connected', linkedAt: new Date() })
      .returning();
    session = { id: row?.id ?? '', workspaceId, name: 'Main', phone: null };
    owner = await login(app, OWNER.username, OWNER.password);

    const inbound = new InboundProcessor(ctx);
    shared.socket = { ev, user: { id: '254700000000:1@s.whatsapp.net' } };
    conn = await createProvider(ctx.logger).open({
      sessionId: session.id,
      credentials: {} as never,
      onCredentialError: () => undefined,
      resend: { load: async () => null } as never,
      onEvent: (event) => void inbound.handle(session, event, conn),
    });
  });

  afterAll(async () => {
    process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = before ?? '1';
    whatsapp.close();
    bucket.close();
    rmSync(folder, { recursive: true, force: true });
    await stop(ctx, app);
  });

  async function message(
    id: string,
    kind: 'image' | 'video' | 'audio',
    plain: Buffer,
    key: Record<string, unknown> = {},
  ) {
    const baileys = await import('@whiskeysockets/baileys');
    const mediaKey = randomBytes(32);
    const { iv, cipherKey, macKey } = await baileys.getMediaKeys(mediaKey, kind);
    const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
    const data = Buffer.concat([cipher.update(plain), cipher.final()]);
    const mac = createHmac('sha256', macKey as Buffer)
      .update(iv)
      .update(data)
      .digest()
      .subarray(0, 10);
    const directPath = `/v/${id}`;
    media.set(directPath, Buffer.concat([data, mac]));
    const type = baileys.proto.WebMessageInfo;
    const built = type.fromObject({
      key: { remoteJid: '254712345678@s.whatsapp.net', id, fromMe: false, ...key },
      messageTimestamp: Math.floor(Date.now() / 1000),
      pushName: 'Sam',
      message: {
        viewOnceMessageV2: {
          message: {
            [`${kind}Message`]: {
              directPath,
              mediaKey,
              mimetype: { image: 'image/jpeg', video: 'video/mp4', audio: 'audio/ogg' }[kind],
              fileLength: plain.length,
              viewOnce: true,
              ...(kind === 'audio' ? { ptt: true } : {}),
            },
          },
        },
      },
    });
    return type.decode(type.encode(built).finish());
  }

  const captureOf = async (id: string) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const rows = await ctx.database.db
        .select()
        .from(viewOnceCaptures)
        .where(eq(viewOnceCaptures.providerMessageId, id));
      if (rows.length > 0) return rows;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return [];
  };

  it.each([
    ['image', 'once-image', {}],
    ['video', 'once-video', {}],
    ['audio', 'once-voice', {}],
    [
      'image',
      'once-group',
      { remoteJid: '120363000000000001@g.us', participant: '254712345678@s.whatsapp.net' },
    ],
    ['image', 'once-own', { fromMe: true }],
  ] as const)('saves and serves a view once %s (%s)', async (kind, id, key) => {
    const plain = randomBytes(5000);
    const raw = await message(id, kind, plain, key);
    ev.emit('messages.upsert', { type: 'notify', messages: [raw] });
    const rows = await captureOf(id);
    expect(rows.map((row) => row.failure)).toEqual([null]);
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/view-once/${rows[0]?.id}/file`,
      headers: authed(owner),
    });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.equals(plain)).toBe(true);
  });

  it('keeps one capture when the same message arrives twice', async () => {
    const raw = await message('once-twice', 'image', randomBytes(100));
    ev.emit('messages.upsert', { type: 'notify', messages: [raw] });
    ev.emit('messages.upsert', { type: 'notify', messages: [raw] });
    await captureOf('once-twice');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await captureOf('once-twice')).toHaveLength(1);
  });

  it('says the file is gone only when WhatsApp no longer has it', async () => {
    const raw = await message('once-gone', 'image', randomBytes(100));
    media.delete('/v/once-gone');
    ev.emit('messages.upsert', { type: 'notify', messages: [raw] });
    expect((await captureOf('once-gone'))[0]?.failure).toBe(
      'Not saved: WhatsApp no longer had the file.',
    );
    const broken = await message('once-broken', 'image', randomBytes(100));
    media.set('/v/once-broken', randomBytes(123));
    ev.emit('messages.upsert', { type: 'notify', messages: [broken] });
    expect((await captureOf('once-broken'))[0]?.failure).toContain(
      'Not saved: the file could not be read',
    );
  });
});
