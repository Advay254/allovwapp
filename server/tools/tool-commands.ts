import { TOOL_COMMANDS, type Automation } from '@allov/shared';
import { parseCommand } from '../automation/automation-commands.js';
import { runTool, ToolError } from '../flows/flow-tools.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { guardedRequest } from '../lib/net-guard.js';
import { largestFileBytes } from '../media/media-limit.js';
import type { InboundMessage, ProviderConnection } from '../provider/provider-index.js';
import { getSettings } from '../settings/settings-store.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { startDream } from './tool-dream.js';
import { runChatMediaTool } from './tool-chat-media.js';
import { downloadServers } from './tool-download-server.js';
import { toolHttp } from './tool-http.js';

const COOLDOWN_MS = 5000;
const lastRun = new Map<string, number>();

/** The list of switched on tools. It must not start with the marker, or our echo would run it. */
export function toolHelp(marker: string, on: readonly string[]): string {
  const list = TOOL_COMMANDS.filter((t) => on.includes(t.tool)).map(
    (t) => `${t.label}\n${marker}${t.cmd} ${t.example}\n${t.description}`,
  );
  return list.length ? `Tools\n\n${list.join('\n\n')}` : 'No tools are switched on.';
}

/** Runs a tool command found in a message. Never throws. */
export async function handleToolCommand(
  ctx: AppContext,
  session: SessionRef,
  conn: ProviderConnection | null,
  automation: Automation,
  message: InboundMessage,
): Promise<void> {
  const marker = automation.selfCommands.marker;
  const on = automation.tools?.on ?? [];
  const command = message.text ? parseCommand(message.text, marker) : null;
  if (!command || !conn || on.length === 0) return;
  const entry = TOOL_COMMANDS.find((t) => t.cmd === command.name && on.includes(t.tool));
  if (!entry && command.name !== 'help') return;
  const to = message.chatId;
  const say = (text: string) => conn.send({ to, type: 'text', text });
  try {
    if (!entry) {
      await say(toolHelp(marker, on));
      return;
    }
    const query = command.args.join(' ');
    const media =
      entry.tool === 'sticker' ||
      entry.tool === 'text_sticker' ||
      entry.tool === 'smooth_video' ||
      entry.tool === 'slow_motion';
    if (!query && !media) {
      await say(`Example: ${marker}${entry.cmd} ${entry.example}`);
      return;
    }
    const key = `${session.id}|${to}`;
    if (Date.now() - (lastRun.get(key) ?? 0) < COOLDOWN_MS) return;
    lastRun.set(key, Date.now());
    if (entry.tool === 'dream') {
      await say(await startDream(ctx, session, conn, to, query));
      return;
    }
    if (
      entry.tool === 'sticker' ||
      entry.tool === 'text_sticker' ||
      entry.tool === 'smooth_video' ||
      entry.tool === 'slow_motion'
    ) {
      const problem = await runChatMediaTool(ctx, session, entry.tool, query, message);
      if (problem) await say(problem);
      return;
    }
    const settings = await getSettings(ctx).forWorkspace(session.workspaceId);
    const timeoutMs = settings.flows.httpTimeoutSeconds * 1000;
    const output = await runTool(
      entry.tool,
      { query, option: '' },
      toolHttp(timeoutMs, settings.flows.httpMaxResponseKb * 1024),
      entry.tool === 'download' ? await downloadServers(getSettings(ctx), session.workspaceId) : [],
    );
    const isFile = ['download', 'wallpaper', 'avatar', 'screenshot'].includes(entry.tool);
    if (!isFile || !output.url) {
      await say([output.text, output.url].filter(Boolean).join('\n') || 'Nothing was found.');
      return;
    }
    const file = await guardedRequest(output.url, {
      method: 'GET',
      timeoutMs: Math.max(timeoutMs, 60_000),
      maxBytes: await largestFileBytes(ctx, session.workspaceId),
      requireHttps: false,
      maxRedirects: 3,
    });
    const mimetype = String(file.headers['content-type'] ?? '').split(';')[0] ?? '';
    if (file.status >= 400) await say('The file could not be fetched.');
    else if (mimetype.startsWith('video/'))
      await conn.send({ to, type: 'video', data: file.body, mimetype, caption: '' });
    else if (/^image\/(jpeg|png|webp)$/.test(mimetype))
      await conn.send({ to, type: 'image', data: file.body, mimetype, caption: '' });
    else await say(output.url);
  } catch (err) {
    ctx.logger.warn({ err: describeError(err), sessionId: session.id }, 'tool command failed');
    await say(
      err instanceof ToolError ? err.message : 'That did not work. Please try again.',
    ).catch(() => undefined);
  }
}
