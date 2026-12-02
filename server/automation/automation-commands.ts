import type { Automation } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { listPausedChats, pauseChat, resumeAllChats, resumeChat } from '../chats/chat-store.js';
import { PERSON_SUFFIX } from '../lib/phone.js';
import type { SessionRef } from '../sessions/session-supervisor.js';

/**
 * Commands the owner types in their own chat, for example "!!pause 254712345678 60". Ported from
 * the older gateway (selfcmd). Only commands the operator allowed are understood. The answer is
 * sent back to the same chat.
 */

const HELP: Record<string, string> = {
  help: 'help: this list',
  status: 'status: whether the session is connected and how many chats are paused',
  pause: 'pause <number> [minutes]: stop automation for one chat',
  resume: 'resume <number or all>: start automation again',
  paused: 'paused: chats that are paused now',
};

const clock = (until: Date): string => {
  const minutes = Math.max(1, Math.round((until.getTime() - Date.now()) / 60_000));
  return minutes >= 90 ? `${Math.round(minutes / 60)} h` : `${minutes} min`;
};

export function parseCommand(
  text: string,
  marker: string,
): { name: string; args: string[] } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(marker)) return null;
  const [name, ...args] = trimmed.slice(marker.length).trim().split(/\s+/);
  return name ? { name: name.toLowerCase(), args } : null;
}

export async function runCommand(
  db: Executor,
  session: SessionRef,
  settings: Automation,
  command: { name: string; args: string[] },
  connected: boolean,
): Promise<string> {
  if (!(settings.selfCommands.allowed as string[]).includes(command.name)) {
    return `The command "${command.name}" is not available. Send ${settings.selfCommands.marker}help for the list.`;
  }
  const target = { workspaceId: session.workspaceId, sessionId: session.id };
  switch (command.name) {
    case 'help':
      return (settings.selfCommands.allowed as string[])
        .map((name) => `${settings.selfCommands.marker}${HELP[name] ?? name}`)
        .join('\n');
    case 'status': {
      const paused = await listPausedChats(db, session.id);
      return `${session.name} is ${connected ? 'connected' : 'not connected'}. ${paused.length} chat${paused.length === 1 ? '' : 's'} paused.`;
    }
    case 'paused': {
      const paused = await listPausedChats(db, session.id);
      if (paused.length === 0) return 'No chats are paused.';
      return paused.map((p) => `${p.chatId.split('@')[0]}: ${clock(p.until)} left`).join('\n');
    }
    case 'pause': {
      const digits = (command.args[0] ?? '').replace(/\D/g, '');
      if (digits.length < 7) return `Use ${settings.selfCommands.marker}pause <number> [minutes].`;
      const asked = Number(command.args[1]);
      const minutes =
        Number.isFinite(asked) && asked >= 1
          ? Math.min(asked, 1440)
          : settings.takeover.pauseMinutes;
      const until = new Date(Date.now() + minutes * 60_000);
      await pauseChat(db, { ...target, chatId: `${digits}${PERSON_SUFFIX}` }, until);
      return `Automation is paused for ${digits} for ${clock(until)}.`;
    }
    case 'resume': {
      const which = (command.args[0] ?? '').toLowerCase();
      if (which === 'all') return `Resumed ${await resumeAllChats(db, session.id)} chat(s).`;
      const digits = which.replace(/\D/g, '');
      if (digits.length < 7) return `Use ${settings.selfCommands.marker}resume <number or all>.`;
      return (await resumeChat(db, session.id, `${digits}${PERSON_SUFFIX}`))
        ? `Automation is on again for ${digits}.`
        : `${digits} was not paused.`;
    }
    default:
      return 'That command is not available.';
  }
}
