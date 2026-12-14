/** WhatsApp address helpers. Numbers are digits only, with the country code. */

export const PERSON_SUFFIX = '@s.whatsapp.net';
export const LID_SUFFIX = '@lid';
export const GROUP_SUFFIX = '@g.us';

const PHONE_PATTERN = /^[1-9][0-9]{6,14}$/;
const GROUP_PATTERN = /^[0-9]{5,20}(-[0-9]{1,20})?@g\.us$/;

/** Strict: digits only, 7 to 15 of them, no leading zero. No plus sign, spaces or dashes. */
export function parsePhoneDigits(raw: string): string | null {
  return PHONE_PATTERN.test(raw) ? raw : null;
}

export interface Recipient {
  chatId: string;
  kind: 'person' | 'group';
}

const ADDRESS_PATTERN = /^[0-9]{5,20}@(s\.whatsapp\.net|lid)$/;

/**
 * Accepts a phone number in digits, a group address, or a person's full WhatsApp address as a
 * received message carries it (flows and the chat screen answer with that). Anything else is refused.
 */
export function parseRecipient(raw: string): Recipient | null {
  const value = raw.trim();
  const digits = parsePhoneDigits(value);
  if (digits) return { chatId: `${digits}${PERSON_SUFFIX}`, kind: 'person' };
  if (ADDRESS_PATTERN.test(value)) return { chatId: value, kind: 'person' };
  if (GROUP_PATTERN.test(value)) return { chatId: value, kind: 'group' };
  return null;
}

/** Removes the device part: "2547...:12@s.whatsapp.net" becomes "2547...@s.whatsapp.net". */
export function bareJid(jid: string): string {
  const at = jid.indexOf('@');
  if (at === -1) return jid;
  const user = jid.slice(0, at).split(':')[0] ?? '';
  return `${user}${jid.slice(at)}`;
}

export function isGroupJid(jid: string): boolean {
  return jid.endsWith(GROUP_SUFFIX);
}

/** The digits of a person address, or null for groups and anything unusual. */
export function phoneFromJid(jid: string): string | null {
  const bare = bareJid(jid);
  if (!bare.endsWith(PERSON_SUFFIX)) return null;
  const digits = bare.slice(0, -PERSON_SUFFIX.length);
  return /^[0-9]{5,20}$/.test(digits) ? digits : null;
}
