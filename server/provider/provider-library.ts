/**
 * The one place that imports the WhatsApp library (@whiskeysockets/baileys, ^7.1.1).
 * It is loaded on first use, so a process that never connects a socket never loads it.
 *
 * The library is CommonJS. Under Node ESM its exports can appear on the namespace or under
 * `default`, so both are merged and checked once, with a clear message if something is missing.
 */

export interface WaSocket {
  ev: { on(event: string, handler: (arg: unknown) => void): void };
  user?: { id?: string; name?: string };
  authState: { creds: { registered?: boolean } };
  requestPairingCode(phone: string): Promise<string>;
  sendMessage(
    jid: string,
    content: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<{ key?: { id?: string | null }; message?: unknown } | undefined>;
  logout(): Promise<void>;
  end(error: Error | undefined): void;
  readMessages(keys: unknown[]): Promise<void>;
  sendPresenceUpdate(state: string, jid?: string): Promise<void>;
  presenceSubscribe(jid: string): Promise<void>;
  rejectCall(callId: string, from: string): Promise<void>;
  groupMetadata(jid: string): Promise<WaGroupMetadata>;
  groupFetchAllParticipating(): Promise<Record<string, WaGroupMetadata>>;
  groupParticipantsUpdate(
    jid: string,
    participants: string[],
    action: 'add' | 'remove' | 'promote' | 'demote',
  ): Promise<Array<{ status: string; jid?: string }>>;
  groupSettingUpdate(
    jid: string,
    setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked',
  ): Promise<void>;
}

export interface WaGroupMetadata {
  id: string;
  subject: string;
  desc?: string;
  creation?: number;
  size?: number;
  announce?: boolean;
  restrict?: boolean;
  participants: Array<{
    id: string;
    jid?: string;
    phoneNumber?: string;
    lid?: string;
    admin?: 'admin' | 'superadmin' | null;
  }>;
}

export interface WaKeyStore {
  get(type: string, ids: string[]): Promise<Record<string, unknown>>;
  set(data: Record<string, Record<string, unknown> | undefined>): Promise<void>;
}

export interface WaLibrary {
  DEFAULT_CONNECTION_CONFIG: { version: [number, number, number] };
  makeWASocket(config: Record<string, unknown>): WaSocket;
  initAuthCreds(): Record<string, unknown>;
  BufferJSON: {
    replacer: (key: string, value: unknown) => unknown;
    reviver: (key: string, value: unknown) => unknown;
  };
  proto: { Message: { AppStateSyncKeyData: { fromObject(value: unknown): unknown } } };
  makeCacheableSignalKeyStore(store: WaKeyStore, logger: unknown): WaKeyStore;
  downloadContentFromMessage(descriptor: unknown, type: string): Promise<AsyncIterable<Buffer>>;
}

let loaded: Promise<WaLibrary> | null = null;

export function loadLibrary(): Promise<WaLibrary> {
  if (loaded) return loaded;
  loaded = (async () => {
    const namespace = (await import('@whiskeysockets/baileys')) as unknown as Record<
      string,
      unknown
    >;
    const inner = namespace['default'];
    const merged: Record<string, unknown> = {
      ...(inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : {}),
      ...namespace,
    };
    const makeWASocket =
      typeof inner === 'function'
        ? inner
        : typeof (inner as { default?: unknown } | undefined)?.default === 'function'
          ? (inner as { default: unknown }).default
          : (merged['makeWASocket'] ?? merged['default']);
    const needed = [
      ['makeWASocket', makeWASocket],
      ['DEFAULT_CONNECTION_CONFIG', merged['DEFAULT_CONNECTION_CONFIG']],
      ['initAuthCreds', merged['initAuthCreds']],
      ['BufferJSON', merged['BufferJSON']],
      ['proto', merged['proto']],
      ['makeCacheableSignalKeyStore', merged['makeCacheableSignalKeyStore']],
      ['downloadContentFromMessage', merged['downloadContentFromMessage']],
    ] as const;
    const missing = needed.filter(([, value]) => value === undefined).map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(`The WhatsApp library did not expose: ${missing.join(', ')}.`);
    }
    return { ...merged, makeWASocket } as unknown as WaLibrary;
  })();
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
}
