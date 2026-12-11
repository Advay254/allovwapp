import { wildcardMatch, type Config } from '@allov/shared';
import { bareJid, isGroupJid, phoneFromJid } from '../lib/phone.js';
import type { TriggerData } from './flow-types.js';

const arr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The values {{trigger.*}} reads for an incoming message. */
export function messageTrigger(data: Record<string, unknown>): TriggerData {
  const chatId = String(data['chatId'] ?? '');
  const from = typeof data['from'] === 'string' ? data['from'] : null;
  const number = from ? (phoneFromJid(from) ?? '') : (phoneFromJid(chatId) ?? '');
  // "!lyrics Starboy" gives the command "!lyrics" and the rest "Starboy", for command style flows.
  const parts = /^(\S+)\s*([\s\S]*)$/.exec(str(data['text']).trim());
  return {
    type: 'trigger.message',
    label: `Message from ${number || chatId}`,
    sessionId: String(data['sessionId'] ?? '') || null,
    chatId,
    messageRef: { messageId: String(data['providerMessageId'] ?? ''), sender: from },
    data: {
      text: str(data['text']),
      command: parts?.[1] ?? '',
      args: (parts?.[2] ?? '').trim(),
      type: data['type'] ?? 'text',
      chatId,
      isGroup: isGroupJid(chatId),
      from: number,
      fromJid: from ?? '',
      fromName: data['fromName'] ?? '',
      messageId: data['messageId'] ?? '',
      providerMessageId: data['providerMessageId'] ?? '',
      sessionId: data['sessionId'] ?? '',
      media: data['media'] ?? null,
      timestamp: data['timestamp'] ?? '',
    },
  };
}

/** Does this message satisfy the New message trigger of a flow? */
export function messageMatches(config: Config, data: Record<string, unknown>): boolean {
  const chatId = String(data['chatId'] ?? '');
  const group = isGroupJid(chatId);
  const chatType = str(config['chatType']) || 'direct';
  if (chatType === 'direct' && group) return false;
  if (chatType === 'group' && !group) return false;
  const senders = arr(config['senders'])
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean);
  if (senders.length > 0) {
    const from = typeof data['from'] === 'string' ? data['from'] : chatId;
    if (!senders.includes(phoneFromJid(bareJid(from)) ?? '')) return false;
  }
  const mode = str(config['mode']) || 'any';
  if (mode === 'any') return true;
  const text = str(data['text']);
  if (!text) return false;
  const value = str(config['value']);
  const lower = text.toLowerCase();
  const needle = value.toLowerCase();
  switch (mode) {
    case 'contains':
      return lower.includes(needle);
    case 'starts_with':
      return lower.startsWith(needle);
    case 'equals':
      return lower.trim() === needle.trim();
    case 'wildcard':
      return wildcardMatch(value, text);
    default:
      return false;
  }
}

export function statusTrigger(data: Record<string, unknown>): TriggerData {
  const sender = String(data['senderJid'] ?? '');
  return {
    type: 'trigger.status_received',
    label: `Status from ${phoneFromJid(sender) ?? sender}`,
    sessionId: String(data['sessionId'] ?? '') || null,
    chatId: null,
    messageRef: null,
    data: {
      from: phoneFromJid(sender) ?? '',
      fromName: data['senderName'] ?? '',
      type: data['type'] ?? '',
      text: data['text'] ?? '',
      sessionId: data['sessionId'] ?? '',
      postedAt: data['postedAt'] ?? '',
    },
  };
}

export function statusMatches(config: Config, data: Record<string, unknown>): boolean {
  const senders = arr(config['senders'])
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean);
  if (senders.length === 0) return true;
  return senders.includes(phoneFromJid(String(data['senderJid'] ?? '')) ?? '');
}

export function sessionStatusTrigger(data: Record<string, unknown>): TriggerData {
  return {
    type: 'trigger.session_status',
    label: `Session ${String(data['name'] ?? '')} is ${String(data['status'] ?? '')}`,
    sessionId: String(data['sessionId'] ?? '') || null,
    chatId: null,
    messageRef: null,
    data: {
      sessionId: data['sessionId'] ?? '',
      name: data['name'] ?? '',
      status: data['status'] ?? '',
      previousStatus: data['previousStatus'] ?? '',
      reason: data['reason'] ?? '',
    },
  };
}

export function sessionStatusMatches(config: Config, data: Record<string, unknown>): boolean {
  return arr(config['statuses']).includes(String(data['status'] ?? ''));
}

export function webhookTrigger(body: unknown, sessionId: string | null): TriggerData {
  const data =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : { value: body };
  return {
    type: 'trigger.webhook',
    label: 'Incoming webhook',
    sessionId,
    chatId: null,
    messageRef: null,
    data: { body: data, ...data },
  };
}
