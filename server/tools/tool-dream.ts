import { describeError } from '../lib/log.js';
import type { AppContext } from '../lib/context.js';
import { guardedRequest } from '../lib/net-guard.js';
import type { ProviderConnection } from '../provider/provider-index.js';
import { getSettings, THENA_KEY } from '../settings/settings-store.js';
import type { SessionRef } from '../sessions/session-supervisor.js';

/** The service, model names, sizes and authentication come from Zoro's modules/image_gen.js. */
const THENA = 'https://create.thena.workers.dev';
const MODELS = {
  real: '754019 b5df2e e606f1 a7600b 96b0c8 94',
  movie: '8gg12 61812 6628 19729 6b4a5 5060',
  anime: '5g72h1 y661hp k771ns 33bb21 77bagl 6b 3090',
};
const SIZES: Record<string, [number, number]> = {
  '1:1': [1024, 1024],
  '3:4': [768, 1024],
  '9:16': [576, 1024],
  '4:3': [1024, 768],
  '16:9': [1024, 576],
};
const POLL_MS = 8000;
const LIMIT_MS = 180_000;
const busy = new Set<string>();

export function dreamPayload(query: string) {
  let model: keyof typeof MODELS = 'real';
  let size = SIZES['1:1'] as [number, number];
  let fastMode = false;
  const words = query.split(/\s+/).filter((word) => {
    if (word === '-real' || word === '-movie' || word === '-anime')
      model = word.slice(1) as keyof typeof MODELS;
    else if (Object.hasOwn(SIZES, word)) size = SIZES[word] as [number, number];
    else if (word === '-fast' || word === '-quality') fastMode = word === '-fast';
    else return true;
    return false;
  });
  return {
    prompt: words.join(' '),
    model: MODELS[model],
    creative: false,
    width: size[0],
    height: size[1],
    fastMode,
    enhance: true,
  };
}

/** Starts a picture and returns at once. Returns a sentence to say now. */
export async function startDream(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection,
  to: string,
  query: string,
): Promise<string> {
  const key = await getSettings(ctx).secret(session.workspaceId, THENA_KEY);
  if (!key) return 'Add your Thena API key on the Tools page first.';
  const payload = dreamPayload(query);
  if (!payload.prompt) return 'Describe the picture after the command.';
  if (busy.has(session.id)) return 'A picture is still being made. Please wait for it.';
  busy.add(session.id);

  // Thena takes the key in the User-Agent header.
  const ask = async (path: string, body?: unknown) => {
    const response = await guardedRequest(`${THENA}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'User-Agent': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      timeoutMs: 30_000,
      maxBytes: 15 * 1024 * 1024,
      requireHttps: true,
      maxRedirects: 0,
    });
    return JSON.parse(response.body.toString('utf8')) as { status?: number; image?: string };
  };

  const run = async () => {
    const started = await ask('/create_image_thena_v5', payload);
    if (started.status !== 200 || !started.image) throw new Error('not started');
    const until = Date.now() + LIMIT_MS;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const state = await ask(`/status?id=${encodeURIComponent(started.image)}`);
      if (state.status === 200 && state.image) {
        const data = Buffer.from(state.image, 'base64');
        await conn.send({ to, type: 'image', data, mimetype: 'image/png', caption: '' });
        return;
      }
      if (state.status !== 202) throw new Error('failed');
    }
    throw new Error('timed out');
  };

  void run()
    .catch(async (err) => {
      ctx.logger.warn(
        { err: describeError(err), sessionId: session.id },
        'image generation failed',
      );
      await conn.send({ to, type: 'text', text: 'The picture could not be made.' });
    })
    .catch(() => undefined)
    .finally(() => busy.delete(session.id));
  return 'Making your picture. This can take up to 3 minutes.';
}
