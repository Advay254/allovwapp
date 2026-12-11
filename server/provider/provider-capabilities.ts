import type { CapabilityId } from '@allov/shared';
import { CAPABILITY_IDS } from '@allov/shared';

export interface CapabilityInfo {
  id: CapabilityId;
  description: string;
  available: boolean;
}

/**
 * What the current provider can really do. The API and the dashboard read this list and never
 * show or accept anything that is not marked available here.
 */
const DESCRIPTIONS: Record<CapabilityId, string> = {
  'session.link.pairing_code': 'Link a phone by typing an 8 character code on the phone.',
  'session.link.qr': 'Link a phone by scanning a QR code.',
  'session.disconnect': 'Stop the connection without unlinking the phone.',
  'session.logout': 'Unlink the phone and delete the stored credentials.',
  'message.send.text': 'Send text messages.',
  'message.send.media': 'Send images, video, documents, audio and voice notes.',
  'message.send.location': 'Send a location.',
  'message.send.contact': 'Send a contact card.',
  'message.send.sticker': 'Send a sticker, made from a picture or a short video.',
  'message.react': 'React to a message.',
  'message.edit': 'Edit a message you sent.',
  'message.delete': 'Delete a message for everyone.',
  'message.receive': 'Receive incoming messages, reactions, edits and deletions.',
  'message.status': 'Report sent, delivered and read states of sent messages.',
  'chat.read': 'Mark a chat as read.',
  'chat.presence': 'Show typing or recording, and see when a contact is typing.',
  'status.read': 'Receive, download and view WhatsApp statuses.',
  'group.read': 'List the groups of the linked number and read their members.',
  'group.manage': 'Add, remove, promote and demote members, lock a group and mention everyone.',
};

/** The Baileys provider supports every capability in the list. */
const BAILEYS_AVAILABLE: ReadonlySet<CapabilityId> = new Set(CAPABILITY_IDS);

export function listCapabilities(): CapabilityInfo[] {
  return CAPABILITY_IDS.map((id) => ({
    id,
    description: DESCRIPTIONS[id],
    available: BAILEYS_AVAILABLE.has(id),
  }));
}

export function hasCapability(id: CapabilityId): boolean {
  return BAILEYS_AVAILABLE.has(id);
}
