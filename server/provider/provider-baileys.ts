import { pino } from 'pino';
import { loadAuthState } from './provider-auth-state.js';
import { TtlCache } from './provider-cache.js';
import { loadLibrary, type WaSocket } from './provider-library.js';
import { normalizeInbound, normalizeStatusUpdate } from './provider-normalize.js';
import { getWhatsAppWebVersion } from './provider-version.js';
import type {
  OpenOptions,
  ProviderConnection,
  ProviderEvent,
  SendInput,
  WhatsAppProvider,
} from './provider-types.js';
import type { Logger } from '../lib/log.js';

const DEVICE_CACHE_TTL_MS = 5 * 60 * 1000;
const SENT_MEMORY = 1000;

interface ConnectionUpdate {
  connection?: 'open' | 'close' | 'connecting';
  qr?: string;
  lastDisconnect?: { error?: Error & { output?: { statusCode?: number } } };
}

function phoneOf(id: string | undefined): string | null {
  if (!id) return null;
  const digits = (id.split('@')[0] ?? '').split(':')[0] ?? '';
  return /^[0-9]{5,20}$/.test(digits) ? digits : null;
}

/** Read receipts and presence are never sent on their own. The socket's own calls refuse. */
function lockAutomaticSignals(sock: WaSocket): void {
  const refuse = async (): Promise<never> => {
    throw new Error('Automatic read receipts and presence updates are disabled.');
  };
  sock.readMessages = refuse;
  sock.sendPresenceUpdate = refuse;
}

function contentFor(input: SendInput): Record<string, unknown> {
  switch (input.type) {
    case 'text':
      return { text: input.text };
    case 'image':
      return { image: input.data, caption: input.caption, mimetype: input.mimetype };
    case 'document':
      return {
        document: input.data,
        mimetype: input.mimetype,
        fileName: input.fileName,
        caption: input.caption,
      };
    case 'audio':
      return { audio: input.data, mimetype: input.mimetype, ptt: false };
  }
}

export function createBaileysProvider(log: Logger): WhatsAppProvider {
  return {
    name: 'baileys',
    async open(options: OpenOptions): Promise<ProviderConnection> {
      const library = await loadLibrary();
      const version = await getWhatsAppWebVersion(log);
      const auth = await loadAuthState(library, options.credentials, options.onCredentialError);
      const silent = pino({ level: 'silent' });
      // Messages this socket sent, kept briefly so the library can answer a retry request.
      const sent = new Map<string, unknown>();

      const sock = library.makeWASocket({
        version,
        logger: silent,
        printQRInTerminal: false,
        browser: library.Browsers.macOS('Chrome'),
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 60_000,
        defaultQueryTimeoutMs: 60_000,
        // The library runs a QR cycle even for pairing code logins and closes when it runs out.
        // This keeps the socket alive long enough to type the code on the phone.
        qrTimeout: 10 * 60_000,
        keepAliveIntervalMs: 25_000,
        generateHighQualityLinkPreview: true,
        emitOwnEvents: true,
        fireInitQueries: true,
        retryRequestDelayMs: 250,
        maxMsgRetryCount: 5,
        userDevicesCache: new TtlCache(DEVICE_CACHE_TTL_MS),
        transactionOpts: { maxCommitRetries: 3, delayBetweenTriesMs: 500 },
        auth: { creds: auth.creds, keys: library.makeCacheableSignalKeyStore(auth.keys, silent) },
        getMessage: async (key: { id?: string | null }) => (key.id ? sent.get(key.id) : undefined),
      });
      lockAutomaticSignals(sock);

      const emit = (event: ProviderEvent): void => {
        try {
          options.onEvent(event);
        } catch {
          /* A failing listener must never break the socket. */
        }
      };

      sock.ev.on('creds.update', () => {
        void auth.saveCreds();
      });
      sock.ev.on('connection.update', (arg) => {
        const update = arg as ConnectionUpdate;
        if (update.qr) emit({ kind: 'connection.qr', qr: update.qr });
        if (update.connection === 'open') {
          emit({ kind: 'connection.open', phone: phoneOf(sock.user?.id) });
        } else if (update.connection === 'close') {
          const error = update.lastDisconnect?.error;
          emit({
            kind: 'connection.close',
            code: error?.output?.statusCode ?? null,
            reason: error?.message ?? '',
          });
        }
      });
      sock.ev.on('messages.upsert', (arg) => {
        const upsert = arg as { type?: string; messages?: unknown[] };
        if (upsert.type !== 'notify') return;
        for (const raw of upsert.messages ?? []) {
          const message = normalizeInbound(raw);
          if (message) emit({ kind: 'message.received', message });
        }
      });
      sock.ev.on('messages.update', (arg) => {
        for (const raw of Array.isArray(arg) ? arg : []) {
          const update = normalizeStatusUpdate(raw);
          if (update) emit({ kind: 'message.status', update });
        }
      });

      return {
        get registered() {
          return sock.authState.creds.registered === true;
        },
        requestPairingCode: (phone) => sock.requestPairingCode(phone),
        async send(input) {
          const result = await sock.sendMessage(input.to, contentFor(input));
          const id = result?.key?.id;
          if (!id) throw new Error('WhatsApp did not return a message id.');
          sent.set(id, result.message);
          while (sent.size > SENT_MEMORY) {
            const oldest = sent.keys().next().value;
            if (oldest === undefined) break;
            sent.delete(oldest);
          }
          return { providerMessageId: id };
        },
        close() {
          try {
            sock.end(undefined);
          } catch {
            /* Already closed. */
          }
        },
        logout: () => sock.logout(),
      };
    },
  };
}
