import { guardedRequest, GuardError } from '../lib/net-guard.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { downloadServer } from './tool-download-server.js';

/** One safe read of the owner's download server. Answers in plain words. */
export async function testDownloadServer(
  ctx: AppContext,
  workspaceId: string,
): Promise<{ ok: boolean; message: string }> {
  const server = await downloadServer(getSettings(ctx), workspaceId);
  if (!server) return { ok: false, message: 'Enter the download server address and save first.' };
  try {
    const response = await guardedRequest(server.url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'AllovWapp' },
      timeoutMs: 10_000,
      maxBytes: 64 * 1024,
      requireHttps: false,
      maxRedirects: 2,
    });
    const isCobalt = response.status === 200 && /"cobalt"/.test(response.body.toString('utf8'));
    return isCobalt
      ? { ok: true, message: 'The server answered and looks like a Cobalt server.' }
      : { ok: false, message: 'The address answered, but not like a Cobalt server. Check it.' };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof GuardError ? err.message : 'The server did not answer. Check the address.',
    };
  }
}
