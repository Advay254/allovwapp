import type { DownloadServer } from '../tools/tool-download-server.js'; /**
 * The ready made utilities of the Tool flow step. Each one calls a fixed public service with a
 * short request, and answers with the same fields:
 *
 *   found  true when something was found
 *   text   a message that is ready to send
 *   url    a file address, for pictures and downloads (empty when there is none)
 *
 * The services need no account. Downloads use Cobalt servers, see Settings, Tools.
 */

export type ToolName =
  | 'shorten'
  | 'lyrics'
  | 'imdb'
  | 'wallpaper'
  | 'avatar'
  | 'screenshot'
  | 'download'
  | 'text_sticker'
  | 'smooth_video'
  | 'slow_motion';

export const AVATAR_STYLES = [
  'adventurer',
  'adventurer-neutral',
  'avataaars',
  'avataaars-neutral',
  'big-ears',
  'big-ears-neutral',
  'big-smile',
  'bottts',
  'bottts-neutral',
  'croodles',
  'dylan',
  'micah',
] as const;

export interface ToolInput {
  query: string;
  /** Avatar style, wallpaper shape or download kind, depending on the tool. */
  option: string;
}

export interface ToolOutput {
  found: boolean;
  text: string;
  url: string;
  [key: string]: unknown;
}

export interface ToolHttp {
  (
    url: string,
    init?: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
  ): Promise<{ status: number; body: unknown }>;
}

export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'ToolError';
  }
}

const none = (text: string): ToolOutput => ({ found: false, text, url: '' });
const enc = encodeURIComponent;

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function need(input: ToolInput, what: string): string {
  const q = input.query.trim();
  if (!q) throw new ToolError('missing_input', `This tool needs ${what}.`);
  return q;
}

function httpAddress(raw: string): string {
  const value = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ToolError('invalid_url', 'That is not a web address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ToolError('invalid_url', 'Only http and https addresses work.');
  }
  return url.toString();
}

function serviceFailed(name: string, status: number): never {
  throw new ToolError(
    'service_error',
    `${name} answered ${status}. Try again in a moment.`,
    status === 429 || status >= 500,
  );
}

async function shorten(input: ToolInput, http: ToolHttp): Promise<ToolOutput> {
  const target = httpAddress(need(input, 'a web address to shorten'));
  const res = await http(`https://is.gd/create.php?format=json&url=${enc(target)}`);
  const body = obj(res.body);
  if (text(body['shorturl'])) {
    const short = text(body['shorturl']);
    return { found: true, text: short, url: '', short, original: target };
  }
  if (res.status >= 500) serviceFailed('The link shortener', res.status);
  return none(text(body['errormessage']) || 'That link could not be shortened.');
}

async function lyrics(input: ToolInput, http: ToolHttp): Promise<ToolOutput> {
  const q = need(input, 'a song title, and an artist if you know it');
  const res = await http(`https://lrclib.net/api/search?q=${enc(q)}`);
  if (res.status >= 400) serviceFailed('The lyrics service', res.status);
  const hit = list(res.body)
    .map(obj)
    .find((item) => text(item['plainLyrics']).trim() !== '');
  if (!hit) return none(`No lyrics found for "${q}".`);
  const title = text(hit['trackName']);
  const artist = text(hit['artistName']);
  const words = text(hit['plainLyrics']).trim();
  return {
    found: true,
    text: `*${title}* by ${artist}\n\n${words}`.slice(0, 6000),
    url: '',
    title,
    artist,
    lyrics: words,
  };
}

async function imdb(input: ToolInput, http: ToolHttp): Promise<ToolOutput> {
  const q = need(input, 'a movie or series title');
  const res = await http(`https://v3.sg.media-imdb.com/suggestion/x/${enc(q)}.json`);
  if (res.status >= 400) serviceFailed('IMDb', res.status);
  const hit = list(obj(res.body)['d'])
    .map(obj)
    .find((item) => /^tt\d+$/.test(text(item['id'])));
  if (!hit) return none(`No movie or series found for "${q}".`);
  const id = text(hit['id']);
  const title = text(hit['l']);
  const year = hit['y'] ? String(hit['y']) : '';
  const kind = text(hit['q']) || 'Title';
  const cast = text(hit['s']);
  const link = `https://www.imdb.com/title/${id}/`;
  const image = text(obj(hit['i'])['imageUrl']);
  const lines = [`*${title}*${year ? ` (${year})` : ''}`, kind];
  if (cast) lines.push(`Cast: ${cast}`);
  lines.push(link);
  return {
    found: true,
    text: lines.join('\n'),
    url: image,
    title,
    year,
    kind,
    cast,
    id,
    link,
  };
}

async function wallpaper(input: ToolInput, http: ToolHttp): Promise<ToolOutput> {
  const q = need(input, 'what the wallpaper should show');
  const shape = input.option === 'mobile' ? '&ratios=portrait' : '';
  const res = await http(
    `https://wallhaven.cc/api/v1/search?q=${enc(q)}&categories=111&purity=100&sorting=relevance${shape}`,
  );
  if (res.status >= 400) serviceFailed('Wallhaven', res.status);
  const items = list(obj(res.body)['data'])
    .map(obj)
    .filter((item) => /^https:\/\//.test(text(item['path'])));
  if (items.length === 0) return none(`No wallpapers found for "${q}".`);
  const pick = items[Math.floor(Math.random() * Math.min(items.length, 8))] ?? items[0];
  const url = text(pick?.['path']);
  return { found: true, text: `Wallpaper: ${q}`, url, page: text(pick?.['url']) };
}

function avatar(input: ToolInput): ToolOutput {
  const style = (AVATAR_STYLES as readonly string[]).includes(input.option)
    ? input.option
    : (AVATAR_STYLES[Math.floor(Math.random() * AVATAR_STYLES.length)] ?? 'adventurer');
  const seed = input.query.trim() || Math.random().toString(36).slice(2, 12);
  const url = `https://api.dicebear.com/9.x/${style}/png?seed=${enc(seed)}&size=512`;
  return { found: true, text: `Avatar (${style})`, url, style, seed };
}

function screenshot(input: ToolInput): ToolOutput {
  const target = httpAddress(need(input, 'a web address'));
  const url = `https://image.thum.io/get/width/1280/crop/900/noanimate/${target}`;
  return { found: true, text: target, url, page: target };
}

/** Asks one server. Null when it is down or could not fetch the link. */
async function askDownload(
  server: DownloadServer,
  target: string,
  audio: boolean,
  http: ToolHttp,
): Promise<ToolOutput | null> {
  try {
    const res = await http(server.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(server.key ? { Authorization: `Api-Key ${server.key}` } : {}),
      },
      body: JSON.stringify({
        url: target,
        downloadMode: audio ? 'audio' : 'auto',
        videoQuality: '720',
        // H264 is the codec WhatsApp and phone browsers play.
        youtubeVideoCodec: 'h264',
      }),
    });
    const body = obj(res.body);
    const status = text(body['status']);
    if (status === 'tunnel' || status === 'redirect') {
      const url = text(body['url']);
      if (!url) return null;
      const filename = text(body['filename']);
      return { found: true, text: filename || 'Download ready', url, filename };
    }
    if (status === 'picker') {
      const first = list(body['picker']).map(obj)[0];
      const url = text(first?.['url']) || text(body['audio']);
      if (url) return { found: true, text: 'Download ready', url, filename: '' };
    }
    return null;
  } catch {
    return null;
  }
}

async function download(
  input: ToolInput,
  http: ToolHttp,
  servers: DownloadServer[],
): Promise<ToolOutput> {
  if (servers.length === 0) {
    throw new ToolError(
      'not_configured',
      'No download server is set up. Add one in Settings, Tools, or allow community servers.',
    );
  }
  const target = httpAddress(need(input, 'the address of a video or post'));
  for (const server of servers) {
    const result = await askDownload(server, target, input.option === 'audio', http);
    if (result) return result;
  }
  return none('No download server could fetch that. Check the link or try again later.');
}

/** Runs one tool. Network calls go through `http`, so tests can replace them. */
export async function runTool(
  name: ToolName,
  input: ToolInput,
  http: ToolHttp,
  servers: DownloadServer[] = [],
): Promise<ToolOutput> {
  switch (name) {
    case 'shorten':
      return shorten(input, http);
    case 'lyrics':
      return lyrics(input, http);
    case 'imdb':
      return imdb(input, http);
    case 'wallpaper':
      return wallpaper(input, http);
    case 'avatar':
      return avatar(input);
    case 'screenshot':
      return screenshot(input);
    case 'download':
      return download(input, http, servers);
    case 'text_sticker':
    case 'smooth_video':
    case 'slow_motion':
      // These send into a chat and are run by flow-node-media.ts.
      throw new ToolError('needs_chat', 'This tool only runs inside a flow.');
  }
}

/** Tools that change something outside this service. A test run does not call them. */
export const TOOLS_WITH_EFFECTS: ReadonlySet<ToolName> = new Set([
  'shorten',
  'download',
  'text_sticker',
  'smooth_video',
  'slow_motion',
]);
