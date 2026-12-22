import { AwsClient } from 'aws4fetch';
import type { Settings } from '@allov/shared';
import { AppError } from '../lib/app-error.js';
import { Readable } from 'node:stream';
import { GuardError, assertPublicUrl, guardedStream } from '../lib/net-guard.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';

/**
 * Files (status pictures and videos) live in an S3 compatible bucket the operator sets up. The
 * database holds only the key. Requests are signed with aws4fetch and use path style addresses,
 * which every S3 compatible service accepts.
 */

const TIMEOUT_MS = 30_000;
const PUT_TIMEOUT_MS = 180_000;

export interface Bucket {
  put(key: string, data: Buffer | Blob, mimetype: string): Promise<void>;
  /** Reads a file. A range such as `bytes=0-1023` returns only that part, with status 206. */
  get(key: string, range?: string): Promise<Response>;
  remove(key: string): Promise<void>;
}

function base(settings: Settings['storage']): string {
  const url = new URL(settings.endpoint);
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new Error('The endpoint must be http or https.');
  return `${url.origin}${url.pathname.replace(/\/$/, '')}/${encodeURIComponent(settings.bucket)}`;
}

const objectUrl = (root: string, key: string): string =>
  `${root}/${key.split('/').map(encodeURIComponent).join('/')}`;

export function makeBucket(
  settings: Settings['storage'],
  secret: string,
  allowPrivate = false,
): Bucket {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: secret,
    region: settings.region || 'auto',
    service: 's3',
  });
  const root = base(settings);
  // The timeout covers the wait for an answer only. Ending it then lets a large file stream to a
  // slow phone for as long as it needs.
  const call = async (
    key: string,
    init: { method: string; headers?: Record<string, string>; body?: Blob | Uint8Array },
    timeoutMs = TIMEOUT_MS,
  ): Promise<Response> => {
    const body =
      init.body === undefined
        ? undefined
        : Buffer.from(init.body instanceof Blob ? await init.body.arrayBuffer() : init.body);
    const url = objectUrl(root, key);
    const signed = await client.sign(url, {
      method: init.method,
      ...(init.headers ? { headers: init.headers } : {}),
      ...(body ? { body: new Uint8Array(body) } : {}),
    });
    // The checked address is the one that is used, and a redirect is never followed.
    const answer = await guardedStream(url, {
      method: init.method as 'GET' | 'PUT' | 'DELETE',
      headers: Object.fromEntries(signed.headers.entries()),
      ...(body ? { body } : {}),
      timeoutMs,
      requireHttps: false,
      allowPrivate,
    });
    const headers = new Headers();
    for (const [name, value] of Object.entries(answer.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    if ([204, 205, 304].includes(answer.status)) {
      answer.body.destroy();
      return new Response(null, { status: answer.status, headers });
    }
    return new Response(Readable.toWeb(answer.body) as ReadableStream, {
      status: answer.status,
      headers,
    });
  };
  return {
    async put(key, data, mimetype) {
      const response = await call(
        key,
        {
          method: 'PUT',
          body: data instanceof Blob ? data : new Uint8Array(data),
          headers: { 'content-type': mimetype },
        },
        PUT_TIMEOUT_MS,
      );
      if (!response.ok) throw new Error(`Storage answered ${response.status} when saving a file.`);
    },
    async get(key, range) {
      const response = await call(key, {
        method: 'GET',
        ...(range ? { headers: { range } } : {}),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Storage answered ${response.status} when reading a file.`);
      }
      return response;
    },
    async remove(key) {
      const response = await call(key, { method: 'DELETE' });
      await response.body?.cancel();
      if (!response.ok && response.status !== 404)
        throw new Error(`Storage answered ${response.status} when removing a file.`);
    },
  };
}

/** The bucket of a workspace, or null when storage is not fully set up. */
export async function bucketFor(ctx: AppContext, workspaceId: string): Promise<Bucket | null> {
  const store = getSettings(ctx);
  const values = (await store.forWorkspace(workspaceId)).storage;
  const secret = await store.storageSecret(workspaceId);
  if (!values.endpoint || !values.bucket || !values.accessKeyId || !secret) return null;
  try {
    // The endpoint is held to the same network rules as every other outbound address.
    await assertPublicUrl(values.endpoint, false);
    return makeBucket(values, secret);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    return null;
  }
}

export async function requireBucket(ctx: AppContext, workspaceId: string): Promise<Bucket> {
  const bucket = await bucketFor(ctx, workspaceId);
  if (!bucket) throw new AppError('storage_not_configured');
  return bucket;
}

/** Writes and removes a tiny object, so a wrong key or bucket shows up here. */
export async function testStorage(
  ctx: AppContext,
  workspaceId: string,
): Promise<{ ok: boolean; message: string }> {
  const bucket = await bucketFor(ctx, workspaceId);
  if (!bucket)
    return { ok: false, message: 'Fill in the endpoint, bucket, access key id and secret first.' };
  const key = `allov-check/${Date.now()}.txt`;
  try {
    await bucket.put(key, Buffer.from('ok'), 'text/plain');
    await bucket.get(key).then((response) => response.arrayBuffer());
    await bucket.remove(key);
    return { ok: true, message: 'The bucket accepted a test file and returned it.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message.slice(0, 200) : 'The bucket did not answer.',
    };
  }
}
