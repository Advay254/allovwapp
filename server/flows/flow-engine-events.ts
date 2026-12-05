import {
  messageMatches,
  messageTrigger,
  sessionStatusMatches,
  sessionStatusTrigger,
  statusMatches,
  statusTrigger,
} from './flow-triggers.js';
import type { LiveFlow, LiveFlows } from './flow-live.js';
import type { WaitRegistry } from './flow-waits.js';
import type { TriggerData } from './flow-types.js';

/** What event routing needs from the engine. */
export interface EventHost {
  live: LiveFlows;
  waits: WaitRegistry;
  fire: (
    flow: LiveFlow,
    trigger: TriggerData,
    dedupeKey: string,
    chatKey: string | null,
  ) => Promise<void>;
}

/** Finds the flows that listen for an event and starts them. A message a waiting run consumed starts nothing for that flow. */
export async function routeMessage(
  host: EventHost,
  workspaceId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const sessionId = String(data['sessionId'] ?? '');
  const chatId = String(data['chatId'] ?? '');
  const text = String(data['text'] ?? '');
  const consumedBy = sessionId
    ? host.waits.deliver(sessionId, chatId, { text, messageId: String(data['messageId'] ?? '') })
    : null;
  const candidates = await host.live.listening(workspaceId, 'trigger.message', sessionId);
  const trigger = messageTrigger(data);
  const eventKey = String(data['providerMessageId'] || data['messageId'] || '');
  for (const flow of candidates) {
    if (flow.id === consumedBy) continue;
    const config = flow.compiled.trigger.config;
    if (!messageMatches(config, data)) continue;
    await host.fire(flow, trigger, `msg:${eventKey}`, `${sessionId}|${chatId}`);
  }
}

export async function routeStatus(
  host: EventHost,
  workspaceId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const sessionId = String(data['sessionId'] ?? '');
  const trigger = statusTrigger(data);
  for (const flow of await host.live.listening(workspaceId, 'trigger.status_received', sessionId)) {
    if (!statusMatches(flow.compiled.trigger.config, data)) continue;
    await host.fire(flow, trigger, `status:${String(data['providerMessageId'] ?? '')}`, null);
  }
}

export async function routeSessionStatus(
  host: EventHost,
  workspaceId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const sessionId = String(data['sessionId'] ?? '');
  const trigger = sessionStatusTrigger(data);
  for (const flow of await host.live.listening(workspaceId, 'trigger.session_status', sessionId)) {
    if (!sessionStatusMatches(flow.compiled.trigger.config, data)) continue;
    await host.fire(
      flow,
      trigger,
      `session:${sessionId}:${String(data['status'])}:${Math.floor(Date.now() / 1000)}`,
      null,
    );
  }
}
