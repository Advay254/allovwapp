import type { SettingsStore } from '../settings/settings-store.js';

export const DOWNLOAD_KEY = 'cobaltApiKey';

/**
 * Public Cobalt servers used when the owner's server is missing or fails. The list comes from
 * COBALT_INSTANCES in modules/yt.js of the owner's earlier Zoro bot. They are run by other people,
 * so Settings, Tools has a switch to turn them off.
 */
export const COMMUNITY_DOWNLOAD_SERVERS: readonly string[] = [
  'https://api.cobalt.blackcat.sweeux.org',
  'https://api.dl.woof.monster',
  'https://cobaltapi.squair.xyz',
  'https://cobaltapi.kittycat.boo',
];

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

/** Every server to try, in order. The owner's key never goes to a community server. */
export async function downloadServers(
  store: SettingsStore,
  workspaceId: string,
): Promise<DownloadServer[]> {
  const own = await downloadServer(store, workspaceId);
  const { communityDownloads } = (await store.forWorkspace(workspaceId)).tools;
  const others = communityDownloads
    ? COMMUNITY_DOWNLOAD_SERVERS.map((url) => ({ url, key: '' }))
    : [];
  return own ? [own, ...others] : others;
}
