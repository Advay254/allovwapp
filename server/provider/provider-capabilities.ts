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
  'message.send.media': 'Send images, documents and audio.',
  'message.receive': 'Receive incoming messages.',
  'message.status': 'Report sent, delivered and read states of sent messages.',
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
