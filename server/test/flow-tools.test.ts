import { afterEach, describe, expect, it } from 'vitest';
import { FLOW_SPECS, FLOW_UTILITIES } from '@allov/shared';
import { runTool, ToolError, type ToolHttp } from '../flows/flow-tools.js';
import { messageTrigger } from '../flows/flow-triggers.js';

const reply =
  (status: number, body: unknown): ToolHttp =>
  async () => ({ status, body });

const never: ToolHttp = async () => {
  throw new Error('No request was expected.');
};

afterEach(() => {
  delete process.env['COBALT_API_URL'];
  delete process.env['COBALT_API_KEY'];
});

describe('flow tools', () => {
  it('shortens a link and refuses text that is not a web address', async () => {
    const out = await runTool(
      'shorten',
      { query: 'example.com/page', option: '' },
      reply(200, { shorturl: 'https://is.gd/abc' }),
    );
    expect(out).toMatchObject({ found: true, text: 'https://is.gd/abc' });
    await expect(
      runTool('shorten', { query: 'ftp://x', option: '' }, never),
    ).rejects.toBeInstanceOf(ToolError);
    const failed = await runTool(
      'shorten',
      { query: 'https://x.test', option: '' },
      reply(200, { errorcode: 1, errormessage: 'Bad link' }),
    );
    expect(failed).toMatchObject({ found: false, text: 'Bad link' });
  });

  it('reads lyrics and skips results without words', async () => {
    const http = reply(200, [
      { trackName: 'A', artistName: 'B', plainLyrics: '' },
      {
        trackName: 'Starboy',
        artistName: 'The Weeknd',
        plainLyrics: 'I am tryna put you in the worst mood',
      },
    ]);
    const out = await runTool('lyrics', { query: 'starboy', option: '' }, http);
    expect(out.found).toBe(true);
    expect(out.text).toContain('*Starboy* by The Weeknd');
    const none = await runTool('lyrics', { query: 'zzz', option: '' }, reply(200, []));
    expect(none).toMatchObject({ found: false, url: '' });
  });

  it('turns a service failure into a retryable error', async () => {
    await expect(
      runTool('lyrics', { query: 'x', option: '' }, reply(503, {})),
    ).rejects.toMatchObject({ code: 'service_error', retryable: true });
  });

  it('summarizes an IMDb title', async () => {
    const out = await runTool(
      'imdb',
      { query: 'inception', option: '' },
      reply(200, {
        d: [
          { id: 'nm0000138', l: 'Leonardo DiCaprio' },
          {
            id: 'tt1375666',
            l: 'Inception',
            y: 2010,
            q: 'feature',
            s: 'Leonardo DiCaprio, Joseph Gordon-Levitt',
            i: { imageUrl: 'https://m.media-amazon.com/x.jpg' },
          },
        ],
      }),
    );
    expect(out).toMatchObject({
      found: true,
      id: 'tt1375666',
      url: 'https://m.media-amazon.com/x.jpg',
    });
    expect(out.text).toContain('*Inception* (2010)');
    expect(out.text).toContain('https://www.imdb.com/title/tt1375666/');
  });

  it('picks only https wallpapers', async () => {
    const out = await runTool(
      'wallpaper',
      { query: 'sea', option: 'mobile' },
      reply(200, {
        data: [{ path: 'http://insecure/x.jpg' }, { path: 'https://w.wallhaven.cc/a.jpg' }],
      }),
    );
    expect(out).toMatchObject({ found: true, url: 'https://w.wallhaven.cc/a.jpg' });
    expect(
      await runTool('wallpaper', { query: 'sea', option: '' }, reply(200, { data: [] })),
    ).toMatchObject({
      found: false,
    });
  });

  it('builds avatar and screenshot addresses without calling anything', async () => {
    const a = await runTool('avatar', { query: 'zoro', option: 'bottts' }, never);
    expect(a.url).toBe('https://api.dicebear.com/9.x/bottts/png?seed=zoro&size=512');
    const random = await runTool('avatar', { query: '', option: 'not-a-style' }, never);
    expect(random.url).toMatch(/^https:\/\/api\.dicebear\.com\/9\.x\/[a-z-]+\/png\?seed=/);
    const s = await runTool('screenshot', { query: 'example.com', option: '' }, never);
    expect(s.url).toBe(
      'https://image.thum.io/get/width/1280/crop/900/noanimate/https://example.com/',
    );
  });

  it('falls back to the next download server and gives one plain message', async () => {
    const asked: string[] = [];
    const servers = [
      { url: 'https://a.test', key: '' },
      { url: 'https://b.test', key: '' },
      { url: 'https://c.test', key: '' },
    ];
    const ok = await runTool(
      'download',
      { query: 'https://v.test/1', option: '' },
      async (url) => {
        asked.push(url);
        if (url === 'https://a.test') throw new Error('down');
        return { status: 200, body: { status: 'redirect', url: 'https://f.test/v.mp4' } };
      },
      servers,
    );
    expect(ok.url).toBe('https://f.test/v.mp4');
    expect(asked).toEqual(['https://a.test', 'https://b.test']);
    const none = await runTool(
      'download',
      { query: 'https://v.test/1', option: '' },
      reply(500, {}),
      servers,
    );
    expect(none).toMatchObject({ found: false });
    expect(none.text).not.toContain('a.test');
  });

  it('needs a Cobalt server for downloads and sends the key when set', async () => {
    await expect(
      runTool('download', { query: 'https://v.test/1', option: '' }, never),
    ).rejects.toMatchObject({
      code: 'not_configured',
    });
    const server = [{ url: 'https://cobalt.example.com/', key: 'secret' }];
    let seen: { url: string; init?: Parameters<ToolHttp>[1] } | null = null;
    const out = await runTool(
      'download',
      { query: 'https://v.test/1', option: 'audio' },
      async (url, init) => {
        seen = { url, init };
        return {
          status: 200,
          body: { status: 'tunnel', url: 'https://cobalt.example.com/t/1', filename: 'a.mp3' },
        };
      },
      server,
    );
    expect(out).toMatchObject({ found: true, url: 'https://cobalt.example.com/t/1' });
    const call = seen as unknown as { init: { headers: Record<string, string>; body: string } };
    expect(call.init.headers['Authorization']).toBe('Api-Key secret');
    expect(JSON.parse(call.init.body)).toMatchObject({ downloadMode: 'audio' });
    const failed = await runTool(
      'download',
      { query: 'https://v.test/1', option: '' },
      reply(200, { status: 'error', error: { code: 'error.api.fetch.fail' } }),
      server,
    );
    expect(failed.found).toBe(false);
  });
});

describe('flow steps and trigger', () => {
  it('lists every tool in the catalogue and validates the step', () => {
    expect(FLOW_UTILITIES.map((t) => t.id)).toEqual([
      'shorten',
      'lyrics',
      'imdb',
      'wallpaper',
      'avatar',
      'screenshot',
      'download',
      'text_sticker',
      'smooth_video',
      'slow_motion',
    ]);
    const tool = FLOW_SPECS['action.tool'];
    expect(tool.check({ tool: 'lyrics', query: '' })).toEqual(['has no input']);
    expect(tool.check({ tool: 'avatar', query: '' })).toEqual([]);
    expect(tool.check({ tool: 'nope', query: 'x' })).toEqual(['has no tool chosen']);
    const group = FLOW_SPECS['action.group'];
    expect(group.check({ operation: 'remove', target: 'custom', members: '' })).toEqual([
      'has no members',
    ]);
    expect(group.check({ operation: 'remove', target: 'quoted' })).toEqual([]);
    expect(group.check({ operation: 'explode' })).toEqual(['has an unknown operation']);
    const send = FLOW_SPECS['action.send'];
    expect(send.check({ type: 'sticker', source: 'url', url: '' })).toEqual([
      'has no picture address',
    ]);
    expect(send.check({ type: 'sticker', source: 'quoted' })).toEqual([]);
  });

  it('splits a message into a command and its arguments', () => {
    const t = messageTrigger({ chatId: '1203630000@g.us', text: '  .lyrics  Starboy The Weeknd ' });
    expect(t.data['command']).toBe('.lyrics');
    expect(t.data['args']).toBe('Starboy The Weeknd');
    expect(messageTrigger({ chatId: 'x@s.whatsapp.net', text: '.ping' }).data['args']).toBe('');
    expect(messageTrigger({ chatId: 'x@s.whatsapp.net', text: '' }).data['command']).toBe('');
  });
});
