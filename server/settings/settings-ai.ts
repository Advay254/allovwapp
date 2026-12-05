import type { AppContext } from '../lib/context.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { getSettings } from './settings-store.js';

/** Asks the AI endpoint for its model list. The key is sent but never returned or logged. */
export async function testAi(
  ctx: AppContext,
  workspaceId: string,
): Promise<{ ok: boolean; message: string }> {
  const store = getSettings(ctx);
  const ai = (await store.forWorkspace(workspaceId)).ai;
  if (!ai.baseUrl) return { ok: false, message: 'Add the endpoint address first.' };
  const key = await store.aiKey(workspaceId);
  const base = ai.baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  try {
    const response = await guardedRequest(`${base}/models`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      timeoutMs: 10_000,
      maxBytes: 256 * 1024,
      requireHttps: false,
      maxRedirects: 0,
      allowPrivate: ai.allowPrivateNetwork,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: 'The endpoint refused the key. Check the key and try again.' };
    }
    if (response.status >= 400)
      return { ok: false, message: `The endpoint answered ${response.status}. Check the address.` };
    return { ok: true, message: 'The endpoint answered. The connection works.' };
  } catch (err) {
    if (err instanceof GuardError) return { ok: false, message: err.message };
    return { ok: false, message: 'Could not reach the endpoint.' };
  }
}
