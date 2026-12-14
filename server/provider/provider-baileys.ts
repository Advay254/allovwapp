import { LINKED_DEVICE_IDENTITY } from './provider-identity.js';
import { exposeFfmpeg } from '../tools/tool-ffmpeg.js';
import { pino } from 'pino';
import { loadAuthState } from './provider-auth-state.js';
import { TtlCache } from './provider-cache.js';
import {
  loadLibrary,
  type WaGroupMetadata,
  type WaLibrary,
  type WaSocket,
} from './provider-library.js';
import { normalizeStatusUpdate, normalizeUpsert } from './provider-normalize.js';
import { getWhatsAppWebVersion, rejectWhatsAppWebVersion } from './provider-version.js';
import type {
  GroupDetails,
  MediaInfo,
  MessageRef,
  OpenOptions,
  ProviderConnection,
  ProviderEvent,
  QuotedRef,
  SendInput,
  WhatsAppProvider,
} from './provider-types.js';
import type { Logger } from '../lib/log.js';

const DEVICE_CACHE_TTL_MS = 5 * 60 * 1000;
const WATCHED_CHATS = 2000;
const STATUS_JID = 'status@broadcast';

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

function vcardFor(name: string, phone: string): string {
  const clean = name.replace(/[\r\n;]/g, ' ').trim();
  return `BEGIN:VCARD\nVERSION:3.0\nFN:${clean}\nTEL;type=CELL;waid=${phone}:+${phone}\nEND:VCARD`;
}

function contentFor(input: SendInput): Record<string, unknown> {
  switch (input.type) {
    case 'text':
      return input.mentions && input.mentions.length > 0
        ? { text: input.text, mentions: input.mentions }
        : { text: input.text };
    case 'sticker':
      return { sticker: input.data };
    case 'image':
      return { image: input.data, caption: input.caption, mimetype: input.mimetype };
    case 'video':
      return { video: input.data, caption: input.caption, mimetype: input.mimetype };
    case 'document':
      return {
        document: input.data,
        mimetype: input.mimetype,
        fileName: input.fileName,
        caption: input.caption,
      };
    case 'audio':
      return { audio: input.data, mimetype: input.mimetype, ptt: false };
    case 'voice':
      return { audio: input.data, mimetype: input.mimetype, ptt: true };
    case 'location':
      return {
        location: {
          degreesLatitude: input.latitude,
          degreesLongitude: input.longitude,
          name: input.name,
          address: input.address,
        },
      };
    case 'contact':
      return {
        contacts: {
          displayName: input.name,
          contacts: [{ vcard: vcardFor(input.name, input.phone) }],
        },
      };
  }
}

/** A stand in for the quoted message. WhatsApp shows the quoted text from it. */
function quotedFor(quoted: QuotedRef): Record<string, unknown> {
  return {
    key: {
      remoteJid: quoted.chatId,
      id: quoted.providerMessageId,
      fromMe: quoted.fromMe,
      ...(quoted.sender && !quoted.fromMe && quoted.chatId.endsWith('@g.us')
        ? { participant: quoted.sender }
        : {}),
    },
    message: { conversation: quoted.text ?? '' },
  };
}

function keyOf(ref: MessageRef): Record<string, unknown> {
  return {
    remoteJid: ref.chatId,
    id: ref.providerMessageId,
    fromMe: ref.fromMe,
    ...(ref.sender && !ref.fromMe && ref.chatId.endsWith('@g.us')
      ? { participant: ref.sender }
      : {}),
  };
}

function plain(library: WaLibrary, value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value, library.BufferJSON.replacer)) as Record<string, unknown>;
}

/**
 * Turns a stored descriptor back into bytes. A plain { type: 'Buffer', data: [...] } is accepted
 * too: the library's reviver only reads the base64 form, and an unpacked key cannot decrypt.
 */
function revive(library: WaLibrary, value: unknown): unknown {
  return JSON.parse(JSON.stringify(value), (key, entry: unknown) => {
    const held = entry as { type?: unknown; data?: unknown } | null;
    if (held && typeof held === 'object' && held.type === 'Buffer') {
      if (Array.isArray(held.data)) return Buffer.from(held.data as number[]);
    }
    return library.BufferJSON.reviver(key, entry) as unknown;
  });
}

/** Makes the stored descriptor of a file JSON safe, once, before it leaves this folder. */
function packMedia(library: WaLibrary, media: MediaInfo | null): MediaInfo | null {
  return media ? { ...media, descriptor: plain(library, media.descriptor) } : null;
}

function userPart(id: string | undefined): string {
  return ((id ?? '').split('@')[0] ?? '').split(':')[0] ?? '';
}

function groupDetailsOf(meta: WaGroupMetadata, selfIds: string[]): GroupDetails {
  const self = new Set(selfIds.map(userPart).filter((x) => x !== ''));
  // A member can be shown by a private address (@lid). The phone number is kept when WhatsApp
  // provides it, and is null otherwise.
  const participants = meta.participants.map((raw) => {
    const isSelf = [raw.id, raw.jid, raw.phoneNumber, raw.lid].some((id) => self.has(userPart(id)));
    return {
      id: raw.id,
      phone: phoneOf(
        raw.phoneNumber ?? raw.jid ?? (raw.id.endsWith('@s.whatsapp.net') ? raw.id : undefined),
      ),
      admin: raw.admin ?? null,
      isSelf,
    };
  });
  return {
    id: meta.id,
    subject: meta.subject,
    description: meta.desc ?? null,
    size: meta.size ?? participants.length,
    announce: meta.announce === true,
    restrict: meta.restrict === true,
    createdAt: meta.creation ? new Date(meta.creation * 1000) : null,
    selfIsAdmin: participants.some((p) => p.isSelf && p.admin !== null),
    participants,
  };
}

export function createBaileysProvider(log: Logger): WhatsAppProvider {
  return {
    name: 'baileys',
    async open(options: OpenOptions): Promise<ProviderConnection> {
      await exposeFfmpeg();
      const library = await loadLibrary();
      const version = await getWhatsAppWebVersion(log, library.DEFAULT_CONNECTION_CONFIG.version);
      log.info(`Using WhatsApp Web version ${version.join('.')}`);
      let handshakeDone = false;
      const auth = await loadAuthState(library, options.credentials, options.onCredentialError);
      const silent = pino({ level: 'silent' });
      const watched = new Set<string>();

      const emit = (event: ProviderEvent): void => {
        try {
          options.onEvent(event);
        } catch {
          /* A failing listener must never break the socket. */
        }
      };

      const sock: WaSocket = library.makeWASocket({
        version,
        logger: silent,
        printQRInTerminal: false,
        browser: LINKED_DEVICE_IDENTITY,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 60_000,
        defaultQueryTimeoutMs: 60_000,
        // The library runs a QR cycle even for pairing code logins and closes when it runs out.
        // A long timeout keeps the socket alive while the code is typed. QR pairing must keep the
        // library timing, because WhatsApp expires each QR after about 20 to 60 seconds.
        ...(options.pairingCode ? { qrTimeout: 10 * 60_000 } : {}),
        keepAliveIntervalMs: 25_000,
        generateHighQualityLinkPreview: true,
        emitOwnEvents: true,
        fireInitQueries: true,
        retryRequestDelayMs: 250,
        maxMsgRetryCount: 5,
        userDevicesCache: new TtlCache(DEVICE_CACHE_TTL_MS),
        transactionOpts: { maxCommitRetries: 3, delayBetweenTriesMs: 500 },
        auth: { creds: auth.creds, keys: library.makeCacheableSignalKeyStore(auth.keys, silent) },
        // WhatsApp asks for a message again when a recipient could not read it. The stored copy
        // answers it. A miss is counted, so the dashboard can show how many went unanswered.
        getMessage: async (key: { id?: string | null }) => {
          const stored = key.id ? await options.resend.load(key.id) : null;
          emit({ kind: 'retry.request', answered: stored !== null });
          return stored ? (revive(library, JSON.parse(stored)) as unknown) : undefined;
        },
      });

      sock.ev.on('creds.update', () => {
        void auth.saveCreds();
      });
      sock.ev.on('connection.update', (arg) => {
        const update = arg as ConnectionUpdate;
        if (update.qr) {
          // The first QR arrives only after the handshake, so a pairing code can be asked now.
          handshakeDone = true;
          emit({ kind: 'connection.qr', qr: update.qr });
        }
        if (update.connection === 'open') {
          emit({ kind: 'connection.open', phone: phoneOf(sock.user?.id) });
        } else if (update.connection === 'close') {
          const error = update.lastDisconnect?.error;
          if (error?.output?.statusCode === 405) rejectWhatsAppWebVersion(version);
          emit({
            kind: 'connection.close',
            code: error?.output?.statusCode ?? null,
            reason: error?.message ?? '',
          });
        }
      });
      sock.ev.on('messages.upsert', (arg) => {
        const upsert = arg as { type?: string; messages?: unknown[]; requestId?: string };
        if (upsert.type !== 'notify' && upsert.type !== 'append') return;
        for (const raw of upsert.messages ?? []) {
          // Test: ask the owner's phone to resend an empty view once, and log what comes back.
          const held = raw as {
            key?: { id?: string; isViewOnce?: boolean; fromMe?: boolean };
            message?: unknown;
          };
          if (held.key?.isViewOnce && !held.message && !held.key.fromMe) {
            const messageId = held.key.id;
            const ask = (
              sock as unknown as {
                requestPlaceholderResend?: (key: unknown, data: unknown) => Promise<unknown>;
              }
            ).requestPlaceholderResend;
            if (!ask) log.info(`view once resend test ${messageId}: not supported`);
            else
              void ask(held.key, raw)
                .then((id) => log.info(`view once resend test ${messageId}: asked (${String(id)})`))
                .catch(() => log.info(`view once resend test ${messageId}: request failed`));
          } else if (upsert.requestId) {
            log.info(
              `view once resend test ${held.key?.id}: phone answered, ${held.message ? 'with content' : 'empty'}`,
            );
          }
          const event = normalizeUpsert(raw);
          if (!event) continue;
          if (event.kind === 'message.received') {
            // Messages found while catching up on history are not new. Only live ones count.
            const once = event.message.viewOnceCapture;
            const onceMedia = once ? packMedia(library, once.media) : null;
            const quote = event.message.quotedViewOnce;
            const quoteMedia = quote ? packMedia(library, quote.media) : null;
            const message = {
              ...event.message,
              media: packMedia(library, event.message.media),
              quotedViewOnce: quote && quoteMedia ? { ...quote, media: quoteMedia } : null,
              viewOnceCapture: once && onceMedia ? { ...once, media: onceMedia } : null,
            };
            emit({ kind: 'message.received', message });
          } else if (event.kind === 'status.posted') {
            emit({
              kind: 'status.posted',
              status: { ...event.status, media: packMedia(library, event.status.media) },
            });
          } else {
            emit(event);
          }
        }
      });
      sock.ev.on('messages.update', (arg) => {
        for (const raw of Array.isArray(arg) ? arg : []) {
          const update = normalizeStatusUpdate(raw);
          if (update) emit({ kind: 'message.status', update });
        }
      });
      sock.ev.on('presence.update', (arg) => {
        const update = arg as {
          id?: string;
          presences?: Record<string, { lastKnownPresence?: string }>;
        };
        if (!update.id) return;
        for (const [jid, presence] of Object.entries(update.presences ?? {})) {
          emit({
            kind: 'presence.update',
            chatId: update.id,
            sender: jid,
            state: presence.lastKnownPresence ?? 'unavailable',
          });
        }
      });
      const onContacts = (arg: unknown): void => {
        const list = (Array.isArray(arg) ? arg : []) as Array<{
          id?: string;
          lid?: string;
          phoneNumber?: string;
          name?: string;
          notify?: string;
        }>;
        const contacts = list
          .filter(
            (c) =>
              typeof c.id === 'string' &&
              (c.id.endsWith('@s.whatsapp.net') || c.id.endsWith('@lid')),
          )
          .map((c) => {
            const id = c.id as string;
            const phoneJid = id.endsWith('@s.whatsapp.net')
              ? id
              : typeof c.phoneNumber === 'string' && c.phoneNumber !== ''
                ? c.phoneNumber.includes('@')
                  ? c.phoneNumber
                  : `${c.phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`
                : null;
            const lid = id.endsWith('@lid') ? id : (c.lid ?? null);
            return {
              jid: id,
              lid,
              phoneJid,
              savedName: c.name ?? null,
              pushName: c.notify ?? null,
            };
          });
        if (contacts.length > 0) emit({ kind: 'contacts.update', contacts });
      };
      sock.ev.on('lid-mapping.update', (arg: unknown) => {
        const map = arg as { lid?: string; pn?: string };
        if (map.lid && map.pn) {
          emit({
            kind: 'contacts.update',
            contacts: [
              { jid: map.lid, lid: map.lid, phoneJid: map.pn, savedName: null, pushName: null },
            ],
          });
        }
      });
      const onGroups = (arg: unknown): void => {
        for (const raw of Array.isArray(arg) ? arg : []) {
          const g = raw as { id?: string; subject?: string; participants?: unknown[] };
          if (!g.id) continue;
          emit({
            kind: 'group.updated',
            groupId: g.id,
            subject: g.subject ?? null,
            members: g.participants?.length ?? null,
          });
        }
      };
      sock.ev.on('groups.upsert', onGroups);
      sock.ev.on('groups.update', onGroups);
      sock.ev.on('contacts.upsert', onContacts);
      sock.ev.on('contacts.update', onContacts);
      sock.ev.on('call', (arg) => {
        for (const call of (Array.isArray(arg) ? arg : []) as Array<{
          id?: string;
          from?: string;
          status?: string;
        }>) {
          if (call.status === 'offer' && call.id && call.from) {
            emit({ kind: 'call.offer', callId: call.id, from: call.from });
          }
        }
      });

      const statusKey = (ref: { senderJid: string; providerMessageId: string }) => ({
        remoteJid: STATUS_JID,
        id: ref.providerMessageId,
        participant: ref.senderJid,
        fromMe: false,
      });

      return {
        get registered() {
          return sock.authState.creds.registered === true;
        },
        get handshakeDone() {
          return handshakeDone;
        },
        requestPairingCode: (phone) => sock.requestPairingCode(phone),
        async send(input) {
          const content = contentFor(input);
          const result = input.quoted
            ? await sock.sendMessage(input.to, content, { quoted: quotedFor(input.quoted) })
            : await sock.sendMessage(input.to, content);
          const id = result?.key?.id;
          if (!id) throw new Error('WhatsApp did not return a message id.');
          const stored = result.message
            ? JSON.stringify(result.message, (key, value: unknown) =>
                // Preview pictures are file bytes and are not needed to send a message again.
                key === 'jpegThumbnail' ? undefined : library.BufferJSON.replacer(key, value),
              )
            : null;
          return { providerMessageId: id, stored };
        },
        async react(ref, emoji) {
          await sock.sendMessage(ref.chatId, { react: { text: emoji, key: keyOf(ref) } });
        },
        async edit(ref, text) {
          await sock.sendMessage(ref.chatId, { text, edit: keyOf(ref) });
        },
        async deleteForEveryone(ref) {
          await sock.sendMessage(ref.chatId, { delete: keyOf(ref) });
        },
        async markRead(refs) {
          if (refs.length > 0) await sock.readMessages(refs.map(keyOf));
        },
        async sendPresence(to, state) {
          if (to) await sock.sendPresenceUpdate(state, to);
          else await sock.sendPresenceUpdate(state);
        },
        async watchPresence(chatId) {
          if (watched.has(chatId) || chatId.endsWith('@g.us')) return;
          if (watched.size >= WATCHED_CHATS) watched.clear();
          watched.add(chatId);
          await sock.presenceSubscribe(chatId);
        },
        async downloadMedia(info) {
          const type = info.kind === 'sticker' ? 'sticker' : info.kind;
          const held = revive(library, info.descriptor) as Record<string, unknown>;
          const get = (from: unknown) =>
            library.downloadContentFromMessage(from as Parameters<typeof revive>[1] as never, type);
          try {
            return await get(held);
          } catch (err) {
            // A quoted file can carry a stale address. The path alone builds a fresh one.
            if (!held['url'] || !held['directPath']) throw err;
            return get({ ...held, url: undefined });
          }
        },
        async viewStatus(ref) {
          await sock.readMessages([statusKey(ref)]);
        },
        async reactToStatus(ref, emoji) {
          await sock.sendMessage(
            ref.senderJid,
            { react: { text: emoji, key: statusKey(ref) } },
            { statusJidList: [ref.senderJid] },
          );
        },
        rejectCall: (callId, from) => sock.rejectCall(callId, from),
        async listGroups() {
          const all = await sock.groupFetchAllParticipating();
          return Object.values(all).map((g) => ({
            id: g.id,
            subject: g.subject,
            size: g.size ?? g.participants.length,
            announce: g.announce === true,
          }));
        },
        async groupDetails(groupId) {
          const meta = await sock.groupMetadata(groupId);
          const ids = [sock.user?.id, (sock.user as { lid?: string } | undefined)?.lid].filter(
            (id): id is string => typeof id === 'string',
          );
          return groupDetailsOf(meta, ids);
        },
        async updateGroupParticipants(groupId, members, action) {
          const result = await sock.groupParticipantsUpdate(groupId, members, action);
          return result.map((r, i) => ({
            id: r.jid ?? members[i] ?? '',
            status: String(r.status),
          }));
        },
        async setGroupAnnounce(groupId, announce) {
          await sock.groupSettingUpdate(groupId, announce ? 'announcement' : 'not_announcement');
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
