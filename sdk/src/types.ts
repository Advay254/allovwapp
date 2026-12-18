/** The shapes the API returns. Only the fields clients use are listed. */

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'document'
  | 'audio'
  | 'voice'
  | 'location'
  | 'contact';
export type MessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';

export interface Session {
  id: string;
  name: string;
  status: string;
  phoneNumber: string | null;
  linked: boolean;
  lastError: string | null;
  retriesAnswered: number;
  retriesUnanswered: number;
}

export interface Message {
  id: string;
  sessionId: string;
  direction: 'inbound' | 'outbound';
  chatId: string;
  type: string;
  text: string | null;
  status: MessageStatus;
  error: string | null;
  providerMessageId: string | null;
  quotedProviderId: string | null;
  senderName?: string | null;
  quoted?: {
    messageId: string | null;
    senderName: string;
    type: string;
    text: string | null;
  } | null;
  mediaSize?: number | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  /** True when the sender deleted it for everyone. The text and media stay while keeping is on. */
  deleted: boolean;
}

export interface Page<T> {
  items: T[];
  nextBefore: string | null;
}

export interface Chat {
  sessionId: string;
  chatId: string;
  name: string | null;
  isGroup: boolean;
  title: string;
  numberLine: string | null;
  memberCount: number | null;
  pausedUntil: string | null;
  lastText: string | null;
  lastAt: string;
  unread: number;
  messageCount: number;
}

export interface StatusItem {
  id: string;
  sessionId: string;
  senderJid: string;
  senderName: string | null;
  type: string;
  text: string | null;
  hasFile: boolean;
  failure: string | null;
  postedAt: string;
  expiresAt: string;
}

export interface Webhook {
  id: string;
  url: string;
  events: string[];
  sessionId: string | null;
  active: boolean;
}

export interface FlowSummary {
  id: string;
  name: string;
  description: string;
  scope: 'all' | 'session';
  sessionId: string | null;
  triggerType: string | null;
  published: boolean;
  hasChanges: boolean;
  archived: boolean;
  version: number;
  publishedAt: string | null;
  updatedAt: string;
  started24h: number;
  failed24h: number;
}

export interface FlowExecution {
  id: string;
  flowId: string;
  kind: 'success' | 'failed' | 'test';
  status: string;
  triggerLabel: string;
  startedAt: string;
  durationMs: number | null;
  errorMessage: string | null;
}

export interface SendOptions {
  /** Makes a retry safe. The same key with the same request returns the first message. */
  idempotencyKey?: string;
  /** The id of a stored message in the same chat, to quote it. */
  replyTo?: string;
  /** False skips the typing or recording indicator for this send. */
  simulate?: boolean;
}

export type SendBody =
  | { type?: 'text'; text: string }
  | { type: 'image' | 'video' | 'audio' | 'voice'; url: string; caption?: string }
  | { type: 'document'; url: string; fileName?: string; caption?: string }
  | { type: 'location'; latitude: number; longitude: number; placeName?: string; address?: string }
  | { type: 'contact'; contact: { name: string; phone: string } };
