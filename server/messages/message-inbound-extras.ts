import { notifyStatus } from '../flows/flow-index.js';
import { setChatName, upsertContacts } from '../chats/chat-store.js';
import type { AppContext } from '../lib/context.js';
import { bareJid, isGroupJid, phoneFromJid } from '../lib/phone.js';
import type { ProviderConnection, ProviderEvent } from '../provider/provider-index.js';
import { getAutomation } from '../sessions/session-automation.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { storeStatus } from '../statuses/status-service.js';

const pick = (min: number, max: number): number =>
  min + Math.floor(Math.random() * (max - min + 1));

export async function statusPosted(
  ctx: AppContext,
  session: SessionRef,
  event: Extract<ProviderEvent, { kind: 'status.posted' }>,
  conn: ProviderConnection | null,
): Promise<void> {
  const row = await storeStatus(ctx, session, conn, event.status);
  if (row) {
    notifyStatus(ctx, session.workspaceId, {
      sessionId: session.id,
      senderJid: event.status.senderJid,
      senderName: event.status.senderName,
      type: event.status.type,
      text: event.status.text,
      providerMessageId: event.status.providerMessageId,
      postedAt: event.status.timestamp.toISOString(),
    });
  }
  if (!row || !conn) return;
  const automation = await getAutomation(ctx.database.db, session.id);
  const number = phoneFromJid(event.status.senderJid) ?? '';
  const { allow, block } = automation.autoStatus;
  if (block.includes(number) || (allow.length > 0 && !allow.includes(number))) return;
  const ref = {
    senderJid: event.status.senderJid,
    providerMessageId: event.status.providerMessageId,
  };
  if (automation.autoStatus.view) {
    setTimeout(() => void conn.viewStatus(ref).catch(() => undefined), pick(2000, 9000)).unref();
  }
  if (automation.autoStatus.view && automation.autoStatus.react) {
    setTimeout(
      () => void conn.reactToStatus(ref, automation.autoStatus.reaction).catch(() => undefined),
      pick(9000, 20_000),
    ).unref();
  }
}

export async function contacts(
  ctx: AppContext,
  session: SessionRef,
  list: Array<{
    jid: string;
    lid?: string | null;
    phoneJid?: string | null;
    savedName?: string | null;
    pushName?: string | null;
  }>,
): Promise<void> {
  const db = ctx.database.db;
  const cleaned = list.map((c) => ({
    ...c,
    jid: bareJid(c.jid),
    phoneJid: c.phoneJid ? bareJid(c.phoneJid) : null,
  }));
  await upsertContacts(db, session.workspaceId, session.id, cleaned);
  for (const c of cleaned) {
    const name = c.savedName ?? c.pushName;
    if (name) await setChatName(db, session.id, c.phoneJid ?? c.jid, name);
  }
}

/** A name seen on a message. It is the sender's own push name, never a name saved on the phone. */
export async function contact(
  ctx: AppContext,
  session: SessionRef,
  jid: string,
  pushName: string | null,
): Promise<void> {
  if (isGroupJid(jid)) return;
  await contacts(ctx, session, [{ jid, pushName }]);
}

export async function call(
  ctx: AppContext,
  session: SessionRef,
  event: Extract<ProviderEvent, { kind: 'call.offer' }>,
  conn: ProviderConnection | null,
): Promise<void> {
  const automation = await getAutomation(ctx.database.db, session.id);
  if (!conn || !automation.calls.autoReject) return;
  await conn.rejectCall(event.callId, event.from);
  const text = automation.calls.replyText.trim();
  if (text) {
    setTimeout(
      () => void conn.send({ to: bareJid(event.from), type: 'text', text }).catch(() => undefined),
      pick(1500, 4000),
    ).unref();
  }
}
