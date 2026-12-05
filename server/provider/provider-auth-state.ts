import type { WaKeyStore, WaLibrary } from './provider-library.js';
import type { CredentialStore } from './provider-types.js';

export interface AuthState {
  creds: Record<string, unknown>;
  keys: WaKeyStore;
  /** Saves the current credentials. Never throws: the library does not wait for it. */
  saveCreds(): Promise<void>;
}

/**
 * Builds the library's auth state on top of a credential store. One entry per key: "creds" for
 * the credentials and "<type>-<id>" for every Signal key. Reads are one batch. Writes, including
 * deletes, are one batch and go through the store's ordered queue.
 */
export async function loadAuthState(
  library: WaLibrary,
  store: CredentialStore,
  onError: (message: string) => void,
): Promise<AuthState> {
  const { BufferJSON, initAuthCreds, proto } = library;
  const saved = (await store.readMany(['creds'])).get('creds');
  const creds: Record<string, unknown> = saved
    ? (JSON.parse(saved, BufferJSON.reviver) as Record<string, unknown>)
    : initAuthCreds();

  const saveCreds = async (): Promise<void> => {
    try {
      await store.writeMany([['creds', JSON.stringify(creds, BufferJSON.replacer)]]);
    } catch {
      onError('Credentials could not be saved to the database.');
    }
  };

  const keys: WaKeyStore = {
    get: async (type, ids) => {
      const data: Record<string, unknown> = {};
      if (ids.length === 0) return data;
      const stored = await store.readMany(ids.map((id) => `${type}-${id}`));
      for (const id of ids) {
        const text = stored.get(`${type}-${id}`);
        let value: unknown = text ? JSON.parse(text, BufferJSON.reviver) : null;
        if (type === 'app-state-sync-key' && value) {
          value = proto.Message.AppStateSyncKeyData.fromObject(value);
        }
        data[id] = value;
      }
      return data;
    },
    set: async (data) => {
      const entries: Array<[string, string | null]> = [];
      for (const type of Object.keys(data)) {
        const group = data[type] ?? {};
        for (const id of Object.keys(group)) {
          const value = group[id];
          entries.push([
            `${type}-${id}`,
            value ? JSON.stringify(value, BufferJSON.replacer) : null,
          ]);
        }
      }
      if (entries.length === 0) return;
      await store.writeMany(entries);
    },
  };

  return { creds, keys, saveCreds };
}
