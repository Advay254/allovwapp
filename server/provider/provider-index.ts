import type { Logger } from '../lib/log.js';
import { createBaileysProvider } from './provider-baileys.js';
import type { WhatsAppProvider } from './provider-types.js';

export { installConsoleFilter } from './provider-console-filter.js';
export { hasCapability, listCapabilities } from './provider-capabilities.js';
export type {
  CredentialStore,
  GroupDetails,
  GroupMember,
  GroupParticipantAction,
  GroupParticipantResult,
  InboundMessage,
  InboundStatus,
  MediaInfo,
  MessageRef,
  PresenceKind,
  ProviderConnection,
  ProviderEvent,
  QuotedRef,
  ResendSource,
  SendInput,
  SendResult,
  WhatsAppProvider,
} from './provider-types.js';

/** The provider this service uses. It is the only way the rest of the code reaches WhatsApp. */
export function createProvider(log: Logger): WhatsAppProvider {
  return createBaileysProvider(log);
}
