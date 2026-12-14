import { limiter } from '../http/rate-limit.js';
import { largestFileBytes } from '../media/media-limit.js';
import { messageFile } from '../messages/message-file.js';
import { queueMessage } from '../messages/message-service.js';
import { uploadStore } from '../messages/message-uploads.js';
import { findByProviderId, getMessageRow } from '../messages/message-store.js';
import { parseRecipient } from '../lib/phone.js';
import { getSettings } from '../settings/settings-store.js';
import { textPicture } from '../tools/tool-text-sticker.js';
import { MAX_EFFECT_SECONDS, videoEffect } from '../tools/tool-video.js';
import { render } from './flow-resolve.js';
import { sessionFor } from './flow-node-send.js';
import { FlowStepError, type NodeResult, type RunState } from './flow-types.js';

/** Tool step utilities that send their result straight to the chat the flow started from. */

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

async function sourceMessage(run: RunState, sessionId: string) {
  const db = run.services.ctx.database.db;
  const id = String(run.trigger.data['messageId'] ?? '');
  const trigger = id ? await getMessageRow(db, run.workspaceId, id).catch(() => null) : null;
  const quoted = trigger?.quotedProviderId
    ? await findByProviderId(db, run.workspaceId, sessionId, trigger.quotedProviderId)
    : null;
  return { trigger, quoted };
}

export async function mediaTool(
  name: 'text_sticker' | 'smooth_video' | 'slow_motion',
  config: Record<string, unknown>,
  run: RunState,
): Promise<NodeResult> {
  const { ctx } = run.services;
  const sessionId = sessionFor(config, run);
  const to = parseRecipient(run.trigger.chatId ?? '');
  if (!to) throw new FlowStepError('no_chat', 'This tool needs a flow that starts from a message.');
  const answer = (text: string, sent: boolean) => ({
    output: { found: sent, text, url: '', sent },
  });
  const { tools } = await getSettings(ctx).forWorkspace(run.workspaceId);
  if (name !== 'text_sticker' && !tools.videoEffects) {
    throw new FlowStepError(
      'video_effects_off',
      'Video effects are off. An owner or admin can turn them on in Settings, Tools.',
    );
  }
  if (run.mode === 'test_dry') {
    return { ...answer('', false), note: 'Test run: nothing was made or sent.' };
  }
  if (
    !limiter.hit(`send:${sessionId}`, run.services.settings.security.sessionSendPerMinute).allowed
  )
    throw new FlowStepError('rate_limited', 'This session has reached its send limit.', true);
  const { trigger, quoted } = await sourceMessage(run, sessionId);

  let data: Buffer;
  let mimetype: string;
  if (name === 'text_sticker') {
    const text = render(str(config['query']), run).trim() || quoted?.text || '';
    if (!text) return answer('Write some text after the command, or reply to a message.', false);
    const style = str(config['option']) === 'quote' ? 'quote' : 'plain';
    const author =
      quoted?.senderName ?? (quoted ? '' : String(run.trigger.data['senderName'] ?? ''));
    data = await textPicture(text, style, author);
    mimetype = 'image/png';
  } else {
    const source = [quoted, trigger].find((row) => row?.type === 'video');
    if (!source) return answer('Reply to a short video with this command.', false);
    const info = source.mediaInfo as { seconds?: number } | null;
    if ((info?.seconds ?? 0) > MAX_EFFECT_SECONDS) {
      return answer(`The video must be ${MAX_EFFECT_SECONDS} seconds or shorter.`, false);
    }
    const file = await messageFile(ctx, source);
    data = await videoEffect(file, name === 'slow_motion' ? 'slow' : 'smooth', tools);
    mimetype = 'video/mp4';
  }
  const { message } = await queueMessage(ctx.database.db, {
    workspaceId: run.workspaceId,
    sessionId,
    to,
    type: name === 'text_sticker' ? 'sticker' : 'video',
    upload: { data, mimetype },
    uploads: uploadStore(ctx, run.workspaceId, sessionId),
    simulate: true,
    maxMediaBytes: await largestFileBytes(ctx, run.workspaceId),
    rules: run.services.settings.messaging,
  });
  return { output: { found: true, text: '', url: '', sent: true, messageId: message.id } };
}
