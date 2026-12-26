import type { MessageType } from '@allov/shared';

/**
 * The normalized shape of a messaging provider. Everything outside this folder talks to
 * WhatsApp only through these types, so the library behind them can be replaced.
 */

/** Where a provider keeps its credentials. Values are plain text here and encrypted by the store. */
export interface CredentialStore {
  /** Reads and decrypts the named entries. Names that do not exist are missing from the result. */
  readMany(names: string[]): Promise<Map<string, string>>;
  /** Writes entries in one batch, in order after earlier writes. A null value deletes the entry. */
  writeMany(entries: Array<[name: string, value: string | null]>): Promise<void>;
  /** Resolves when every queued write has finished. */
  flush(): Promise<void>;
}

export type MediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker';

/** Everything needed to download a received file later. Plain JSON, safe to store. */
export interface MediaInfo {
  kind: MediaKind;
  descriptor: Record<string, unknown>;
  mimetype: string | null;
  size: number | null;
  fileName: string | null;
  seconds: number | null;
}

export interface InboundMessage {
  providerMessageId: string;
  chatId: string;
  /** The person who wrote it. For a group this is the member, otherwise the chat. */
  sender: string | null;
  senderName: string | null;
  timestamp: Date;
  type: MessageType;
  /** Text or caption. Always null for a view once message. */
  text: string | null;
  viewOnce: boolean;
  /** True when the owner wrote it from the phone or another linked device. */
  fromMe: boolean;
  quotedProviderId: string | null;
  /** What the reply quoted, as WhatsApp sent it. */
  quoted?: { sender: string | null; type: MessageType; text: string | null } | null;
  /** The private address and the phone address of one person, when the message gave both. */
  pairs?: Array<{ lid: string; phoneJid: string }>;
  /** Location and contact details. */
  meta: Record<string, unknown> | null;
  media: MediaInfo | null;
  /**
   * For a view once message: what it holds, so the service can save it. The message itself stays
   * metadata only. Null for every other message.
   */
  /** Set when this message replies to a view once message: the quote carries its file keys. */
  quotedViewOnce?:
    | (NonNullable<InboundMessage['viewOnceCapture']> & {
        providerMessageId: string;
        sender: string | null;
      })
    | null;
  viewOnceCapture: {
    kind: 'image' | 'video' | 'audio';
    caption: string | null;
    media: MediaInfo;
  } | null;
}

export type DeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface StatusUpdate {
  providerMessageId: string;
  chatId: string;
  status: DeliveryStatus;
}

export interface InboundStatus {
  providerMessageId: string;
  senderJid: string;
  senderName: string | null;
  timestamp: Date;
  type: 'text' | 'image' | 'video' | 'audio' | 'other';
  text: string | null;
  media: MediaInfo | null;
}

export type ProviderEvent =
  | { kind: 'connection.open'; phone: string | null }
  | { kind: 'connection.close'; code: number | null; reason: string }
  | { kind: 'connection.qr'; qr: string }
  | { kind: 'message.received'; message: InboundMessage }
  | { kind: 'message.status'; update: StatusUpdate }
  | {
      kind: 'message.reaction';
      chatId: string;
      targetProviderId: string;
      emoji: string;
      sender: string | null;
      fromMe: boolean;
      timestamp: Date;
    }
  | {
      kind: 'message.edited';
      chatId: string;
      providerMessageId: string;
      text: string;
      fromMe: boolean;
    }
  | { kind: 'message.deleted'; chatId: string; providerMessageId: string; fromMe: boolean }
  | { kind: 'status.posted'; status: InboundStatus }
  | { kind: 'presence.update'; chatId: string; sender: string | null; state: string }
  | {
      kind: 'contacts.update';
      contacts: Array<{
        jid: string;
        lid: string | null;
        phoneJid: string | null;
        savedName: string | null;
        pushName: string | null;
      }>;
    }
  | { kind: 'call.offer'; callId: string; from: string }
  | { kind: 'group.updated'; groupId: string; subject: string | null; members: number | null }
  | { kind: 'retry.request'; answered: boolean };

export interface QuotedRef {
  providerMessageId: string;
  chatId: string;
  fromMe: boolean;
  sender: string | null;
  text: string | null;
}

export type SendInput = { to: string; quoted?: QuotedRef } & (
  | { type: 'text'; text: string; mentions?: string[] }
  | { type: 'sticker'; data: Buffer }
  | { type: 'image'; data: Buffer; mimetype: string; caption: string }
  | { type: 'video'; data: Buffer; mimetype: string; caption: string }
  | { type: 'document'; data: Buffer; mimetype: string; fileName: string; caption: string }
  | { type: 'audio'; data: Buffer; mimetype: string }
  | { type: 'voice'; data: Buffer; mimetype: string }
  | { type: 'location'; latitude: number; longitude: number; name: string; address: string }
  | { type: 'contact'; name: string; phone: string }
);

export interface GroupMember {
  id: string;
  phone: string | null;
  admin: 'admin' | 'superadmin' | null;
  /** True for the linked number itself. */
  isSelf: boolean;
}

export interface GroupDetails {
  id: string;
  subject: string;
  description: string | null;
  size: number;
  announce: boolean;
  restrict: boolean;
  createdAt: Date | null;
  selfIsAdmin: boolean;
  participants: GroupMember[];
}

export type GroupParticipantAction = 'add' | 'remove' | 'promote' | 'demote';

export interface GroupParticipantResult {
  id: string;
  status: string;
}

export interface MessageRef {
  chatId: string;
  providerMessageId: string;
  fromMe: boolean;
  sender: string | null;
}

export type PresenceKind = 'composing' | 'recording' | 'paused' | 'available' | 'unavailable';

export interface SendResult {
  providerMessageId: string;
  /** The message in a form the resend store can keep, so a retry request can be answered. */
  stored: string | null;
}

export interface ProviderConnection {
  /** True once the credentials belong to a linked account. */
  readonly registered: boolean;
  /** True once WhatsApp answered the handshake and a pairing code may be requested. */
  readonly handshakeDone: boolean;
  requestPairingCode(phone: string): Promise<string>;
  send(input: SendInput): Promise<SendResult>;
  react(ref: MessageRef, emoji: string): Promise<void>;
  edit(ref: MessageRef, text: string): Promise<void>;
  deleteForEveryone(ref: MessageRef): Promise<void>;
  markRead(refs: MessageRef[]): Promise<void>;
  sendPresence(to: string | null, state: PresenceKind): Promise<void>;
  watchPresence(chatId: string): Promise<void>;
  downloadMedia(info: MediaInfo): Promise<AsyncIterable<Buffer>>;
  /** Posts a status that only the listed people can see. */
  postStatus(
    post: {
      type: 'text' | 'image' | 'video';
      text: string;
      background: string;
      data: Buffer | null;
    },
    audience: string[],
  ): Promise<void>;
  viewStatus(ref: { senderJid: string; providerMessageId: string }): Promise<void>;
  reactToStatus(
    ref: { senderJid: string; providerMessageId: string },
    emoji: string,
  ): Promise<void>;
  rejectCall(callId: string, from: string): Promise<void>;
  /** Every group this number is in, without member lists. */
  listGroups(): Promise<Array<Pick<GroupDetails, 'id' | 'subject' | 'size' | 'announce'>>>;
  groupDetails(groupId: string): Promise<GroupDetails>;
  updateGroupParticipants(
    groupId: string,
    members: string[],
    action: GroupParticipantAction,
  ): Promise<GroupParticipantResult[]>;
  /** True: only admins can write. False: everyone can. */
  setGroupAnnounce(groupId: string, announce: boolean): Promise<void>;
  /** Closes the socket without logging out of WhatsApp. */
  close(): void;
  /** Unlinks this device on the WhatsApp side. Credentials are not touched here. */
  logout(): Promise<void>;
}

/** Where the provider reads stored messages from when WhatsApp asks for a resend. */
export interface ResendSource {
  load(providerMessageId: string): Promise<string | null>;
}

export interface OpenOptions {
  /** True while linking with a pairing code. */
  pairingCode?: boolean;
  sessionId: string;
  credentials: CredentialStore;
  onEvent: (event: ProviderEvent) => void;
  /** Called when credentials could not be saved. The message never holds secrets. */
  onCredentialError: (message: string) => void;
  resend: ResendSource;
}

export interface WhatsAppProvider {
  readonly name: string;
  open(options: OpenOptions): Promise<ProviderConnection>;
}
