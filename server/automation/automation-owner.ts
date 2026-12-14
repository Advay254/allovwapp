import { and, eq, inArray } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import { pauseChat, touchChat } from '../chats/chat-store.js';
import { publish } from '../events/event-bus.js';
import type { AppContext } from '../lib/context.js';
import { TOOL_COMMANDS } from '@allov/shared';
import { handleToolCommand, toolHelp } from '../tools/tool-commands.js';
import { captureQuotedViewOnce, captureViewOnce } from '../view-once/view-once-service.js';
import { isGroupJid, phoneFromJid } from '../lib/phone.js';
import { getMetrics } from '../metrics/metrics-collector.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import { getAutomation } from '../sessions/session-automation.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { enqueueWebhookEvent } from '../webhooks/webhook-events.js';
import type { Batcher } from './automation-batcher.js';
import { parseCommand, runCommand } from './automation-commands.js';

/** Our own send is echoed back by the library. This is how long an echo is given to be matched. */
const ECHO_GRACE_MS = 2500;

export interface OwnerDeps {
  batcher: Batcher;
  /** Stores the message and returns its row, or null when it was already stored. */
  store: (
    message: InboundMessage,
    from: string | null,
  ) => Promise<{ id: string; createdAt: Date } | null>;
}

/**
 * Messages the owner wrote on the phone: self commands, storing them as sent, and the takeover
 * pause that stops automation for a chat while the owner answers by hand.
 */
export async function handleOwnerMessage(
  ctx: AppContext,
  deps: OwnerDeps,
  session: SessionRef,
  message: InboundMessage,
  conn: ProviderConnection | null,
): Promise<void> {
  // Wait for the echo of our own sends to be matched first.
  await new Promise((resolve) => setTimeout(resolve, ECHO_GRACE_MS));
  const db = ctx.database.db;
  const known = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.sessionId, session.id),
        // Naming the direction lets the lookup use the provider id index.
        inArray(messages.direction, ['inbound', 'outbound']),
        eq(messages.providerMessageId, message.providerMessageId),
      ),
    )
    .limit(1);
  if (known[0]) return;
  const selfChat = Boolean(session.phone) && phoneFromJid(message.chatId) === session.phone;
  const automation = await getAutomation(db, session.id);

  if (selfChat && automation.selfCommands.enabled && message.text) {
    const command = parseCommand(message.text, automation.selfCommands.marker);
    const on = automation.tools?.on ?? [];
    const isTool = TOOL_COMMANDS.some((t) => t.cmd === command?.name && on.includes(t.tool));
    if (command && conn && !isTool) {
      let reply = await runCommand(db, session, automation, command, true);
      if (command.name === 'help' && on.length > 0)
        // A heading first, so the echo of this reply is never read as a command.
        reply = `Commands\n${reply}\n\n${toolHelp(automation.selfCommands.marker, on)}`;
      await conn.send({ to: message.chatId, type: 'text', text: reply });
      return;
    }
  }
  const row = await deps.store(message, session.phone);
  if (!row) return;
  void handleToolCommand(ctx, session, conn, automation, message);
  void captureQuotedViewOnce(ctx, session, conn, message);
  // A view once file sent from the owner's other device is saved like any other.
  if (message.viewOnceCapture) void captureViewOnce(ctx, session, conn, message);
  getMetrics(ctx).add(session.workspaceId, session.id, 'sent');
  await touchChat(db, {
    workspaceId: session.workspaceId,
    sessionId: session.id,
    chatId: message.chatId,
    text: message.text ?? `[${message.type}]`,
    type: message.type,
    direction: 'outbound',
    at: row.createdAt,
    unread: false,
  });
  publish(ctx, {
    workspaceId: session.workspaceId,
    type: 'message',
    data: { sessionId: session.id, chatId: message.chatId, messageId: row.id },
  });
  if (automation.takeover.enabled && !selfChat && !isGroupJid(message.chatId)) {
    const until = new Date(Date.now() + automation.takeover.pauseMinutes * 60_000);
    await pauseChat(
      db,
      { workspaceId: session.workspaceId, sessionId: session.id, chatId: message.chatId },
      until,
    );
    deps.batcher.discard(`${session.id}|${message.chatId}`);
    await enqueueWebhookEvent(db, session.workspaceId, 'session.automation', {
      sessionId: session.id,
      kind: 'takeover.started',
      chatId: message.chatId,
      until: until.toISOString(),
    });
    publish(ctx, {
      workspaceId: session.workspaceId,
      type: 'chat',
      data: { sessionId: session.id, chatId: message.chatId },
    });
  }
}
