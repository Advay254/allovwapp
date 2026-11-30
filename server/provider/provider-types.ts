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

export interface InboundMessage {
  providerMessageId: string;
  chatId: string;
  /** The person who wrote it. For a group this is the member, otherwise the chat. */
  sender: string | null;
  timestamp: Date;
  type: MessageType;
  /** Text or caption. Always null for a view once message. */
  text: string | null;
  viewOnce: boolean;
}

export type DeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface StatusUpdate {
  providerMessageId: string;
  chatId: string;
  status: DeliveryStatus;
}

export type ProviderEvent =
  | { kind: 'connection.open'; phone: string | null }
  | { kind: 'connection.close'; code: number | null; reason: string }
  | { kind: 'connection.qr'; qr: string }
  | { kind: 'message.received'; message: InboundMessage }
  | { kind: 'message.status'; update: StatusUpdate };

export type SendInput =
  | { type: 'text'; to: string; text: string }
  | { type: 'image'; to: string; data: Buffer; mimetype: string; caption: string }
  | {
      type: 'document';
      to: string;
      data: Buffer;
      mimetype: string;
      fileName: string;
      caption: string;
    }
  | { type: 'audio'; to: string; data: Buffer; mimetype: string };

export interface ProviderConnection {
  /** True once the credentials belong to a linked account. */
  readonly registered: boolean;
  requestPairingCode(phone: string): Promise<string>;
  send(input: SendInput): Promise<{ providerMessageId: string }>;
  /** Closes the socket without logging out of WhatsApp. */
  close(): void;
  /** Unlinks this device on the WhatsApp side. Credentials are not touched here. */
  logout(): Promise<void>;
}

export interface OpenOptions {
  sessionId: string;
  credentials: CredentialStore;
  onEvent: (event: ProviderEvent) => void;
  /** Called when credentials could not be saved. The message never holds secrets. */
  onCredentialError: (message: string) => void;
}

export interface WhatsAppProvider {
  readonly name: string;
  open(options: OpenOptions): Promise<ProviderConnection>;
}
