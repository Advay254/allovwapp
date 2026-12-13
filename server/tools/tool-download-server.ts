import type { SettingsStore } from '../settings/settings-store.js';

export const DOWNLOAD_KEY = 'cobaltApiKey';

export interface DownloadServer {
  url: string;
  key: string;
}

/**
 * The owner's download server: Settings first, then the optional first run environment values.
 * The environment key is only ever sent to the environment address.
 */
export async function downloadServer(
  store: SettingsStore,
  workspaceId: string,
): Promise<DownloadServer | null> {
  const saved = (await store.forWorkspace(workspaceId)).tools.cobaltUrl.trim();
  const savedKey = await store.secret(workspaceId, DOWNLOAD_KEY);
  const envUrl = (process.env['COBALT_API_URL'] ?? '').trim();
  const url = saved || envUrl;
  if (!url) return null;
  const envKey = url === envUrl ? (process.env['COBALT_API_KEY'] ?? '').trim() : '';
  return { url, key: savedKey ?? envKey };
}
