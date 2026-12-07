import { cronMatches, parseCron } from '@allov/shared';
import type { LiveFlow, LiveFlows } from './flow-live.js';
import type { TriggerData } from './flow-types.js';

/** The schedule flows that are due in this minute, with the trigger each one starts from. */
export async function dueSchedules(
  live: LiveFlows,
  minute: number,
): Promise<Array<{ flow: LiveFlow; trigger: TriggerData }>> {
  const at = new Date(minute * 60_000);
  const out: Array<{ flow: LiveFlow; trigger: TriggerData }> = [];
  for (const flow of await live.all()) {
    if (flow.triggerType !== 'trigger.schedule') continue;
    const config = flow.compiled.trigger.config;
    const cron = parseCron(String(config['cron'] ?? ''));
    const zone = String(config['timezone'] || 'UTC');
    if (!cron || !cronMatches(cron, at, zone)) continue;
    out.push({
      flow,
      trigger: {
        type: 'trigger.schedule',
        label: 'Schedule',
        sessionId: flow.scope === 'session' ? flow.sessionId : null,
        chatId: null,
        messageRef: null,
        data: { scheduledFor: at.toISOString(), timezone: zone },
      },
    });
  }
  return out;
}
