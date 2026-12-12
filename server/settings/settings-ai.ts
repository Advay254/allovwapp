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

const MAX_MODELS = 500;

export interface AiModelsResult {
  ok: boolean;
  message: string;
  listAvailable: boolean;
  models: string[];
}

function modelsFail(message: string, listAvailable = true): AiModelsResult {
  return { ok: false, message, listAvailable, models: [] };
}

/**
 * Loads the model names an OpenAI compatible endpoint offers. A typed key is used for this one
 * call only. When none is typed the saved key is used. Neither is logged, stored or returned.
 */
export async function listAiModels(
  ctx: AppContext,
  workspaceId: string,
  input: { baseUrl: string; apiKey?: string | undefined },
): Promise<AiModelsResult> {
  const store = getSettings(ctx);
  const ai = (await store.forWorkspace(workspaceId)).ai;
  const address = input.baseUrl.trim();
  if (!address) return modelsFail('Add the endpoint address first.');
  const key = input.apiKey?.trim() || (await store.aiKey(workspaceId));
  const base = address.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  try {
    const response = await guardedRequest(`${base}/models`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      timeoutMs: 10_000,
      maxBytes: 1024 * 1024,
      requireHttps: false,
      maxRedirects: 0,
      allowPrivate: ai.allowPrivateNetwork,
    });
    if (response.status === 401 || response.status === 403) {
      return modelsFail('The endpoint did not accept the key. Check the key and try again.');
    }
    if (response.status === 404 || response.status === 405) {
      return modelsFail(
        'This endpoint does not offer a list of models. Type the model name instead.',
        false,
      );
    }
    if (response.status >= 400) {
      return modelsFail(`The endpoint answered ${response.status}. Check the address.`);
    }
    const parsed = JSON.parse(response.body.toString('utf8')) as {
      data?: Array<{ id?: unknown }>;
      models?: Array<{ id?: unknown; name?: unknown }>;
    };
    const entries = parsed.data ?? parsed.models ?? [];
    const names = new Set<string>();
    for (const entry of entries) {
      const raw =
        (entry as { id?: unknown; name?: unknown }).id ?? (entry as { name?: unknown }).name;
      if (typeof raw === 'string' && raw.trim()) names.add(raw.trim().replace(/^models\//, ''));
    }
    const models = [...names].sort((a, b) => a.localeCompare(b)).slice(0, MAX_MODELS);
    if (models.length === 0) {
      return modelsFail(
        'The endpoint answered but listed no models. Type the model name instead.',
        false,
      );
    }
    return {
      ok: true,
      message: `${models.length} model${models.length === 1 ? '' : 's'} found.`,
      listAvailable: true,
      models,
    };
  } catch (err) {
    if (err instanceof GuardError) return modelsFail(err.message);
    if (err instanceof SyntaxError) {
      return modelsFail(
        'The endpoint answered, but not with a model list. Type the model name instead.',
        false,
      );
    }
    return modelsFail('Could not reach the endpoint. Check the address.');
  }
}
