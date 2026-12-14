import { and, eq, inArray } from 'drizzle-orm';
import type { MessageDto, MessageList } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { contacts, messages } from '../db/schema.js';
import { personTitle } from './chat-store.js';

/** Adds sender names and the quoted original to one page of a chat. */
export async function withPeople(
  db: Executor,
  sessionId: string,
  page: MessageList,
): Promise<MessageList> {
  const ids = page.items.map((item) => item.id);
  if (ids.length === 0) return page;
  const extra = await db
    .select({ id: messages.id, quoted: messages.quoted })
    .from(messages)
    .where(inArray(messages.id, ids));
  const quotedById = new Map(extra.map((row) => [row.id, row.quoted]));
  const wanted = page.items.flatMap((item) => item.quotedProviderId ?? []);
  const originals = wanted.length
    ? await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.sessionId, sessionId),
            inArray(messages.direction, ['inbound', 'outbound']),
            inArray(messages.providerMessageId, wanted),
          ),
        )
    : [];
  const original = new Map(originals.map((row) => [row.providerMessageId, row]));
  const people = [
    ...page.items.map((item) => item.sender),
    ...originals.map((row) => row.sender),
    ...extra.map((row) => row.quoted?.sender ?? null),
  ].filter((jid): jid is string => Boolean(jid));
  const known = people.length
    ? await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.sessionId, sessionId), inArray(contacts.canonicalId, people)))
    : [];
  const contactOf = new Map(known.map((row) => [row.canonicalId, row]));
  const nameOf = (jid: string | null, pushName: string | null | undefined): string =>
    jid ? personTitle(jid, contactOf.get(jid) ?? null, pushName ?? null).title : 'Unknown contact';

  return {
    ...page,
    items: page.items.map((item): MessageDto => {
      const stored = quotedById.get(item.id);
      const source = item.quotedProviderId ? original.get(item.quotedProviderId) : undefined;
      const quoted = item.quotedProviderId
        ? source
          ? {
              messageId: source.id,
              senderName:
                source.direction === 'outbound' ? 'You' : nameOf(source.sender, source.senderName),
              type: source.type,
              text: source.deletedAt || source.type === 'view_once' ? null : source.text,
            }
          : stored
            ? {
                messageId: null,
                senderName: nameOf(stored.sender, null),
                type: stored.type,
                text: stored.text,
              }
            : null
        : null;
      return {
        ...item,
        senderName: item.direction === 'inbound' ? nameOf(item.sender, item.senderName) : null,
        quoted,
      };
    }),
  };
}
