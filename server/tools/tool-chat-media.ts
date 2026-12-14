import type { AppContext } from '../lib/context.js';
import { largestFileBytes } from '../media/media-limit.js';
import { messageFile } from '../messages/message-file.js';
import { queueMessage } from '../messages/message-service.js';
import { findByProviderId } from '../messages/message-store.js';
import { uploadStore } from '../messages/message-uploads.js';
import { parseRecipient } from '../lib/phone.js';
import type { InboundMessage } from '../provider/provider-index.js';
import type { SessionRef } from '../sessions/session-supervisor.js';
import { getSettings } from '../settings/settings-store.js';
import { textPicture } from './tool-text-sticker.js';
import { MAX_EFFECT_SECONDS, videoEffect } from './tool-video.js';

export type ChatMediaTool = 'sticker' | 'text_sticker' | 'smooth_video' | 'slow_motion';

/**
 * Sticker and video tools run from a chat command. The result is queued like any other send.
 * Returns a plain sentence to say back when nothing was made, otherwise null.
 */
export async function runChatMediaTool(
  ctx: AppContext,
  session: SessionRef,
  tool: ChatMediaTool,
  query: string,
  message: InboundMessage,
): Promise<string | null> {
  const to = parseRecipient(message.chatId);
  if (!to) return 'This tool does not work in this chat.';
  const settings = await getSettings(ctx).forWorkspace(session.workspaceId);
  const quoted = message.quotedProviderId
    ? await findByProviderId(
        ctx.database.db,
        session.workspaceId,
        session.id,
        message.quotedProviderId,
      )
    : null;

  let data: Buffer;
  let mimetype: string;
  if (tool === 'text_sticker') {
    const text = query || quoted?.text || '';
    if (!text) return 'Write some text after the command, or reply to a message.';
    data = await textPicture(text, 'plain', '');
    mimetype = 'image/png';
  } else if (tool === 'sticker') {
    if (quoted?.type !== 'image') return 'Reply to a picture with this command.';
    data = await messageFile(ctx, quoted);
    mimetype = (quoted.mediaInfo as { mimetype?: string } | null)?.mimetype ?? 'image/jpeg';
  } else {
    if (!settings.tools.videoEffects) return 'Video effects are off in Settings, Tools.';
    if (quoted?.type !== 'video') return 'Reply to a short video with this command.';
    const info = quoted.mediaInfo as { seconds?: number } | null;
    if ((info?.seconds ?? 0) > MAX_EFFECT_SECONDS)
      return `The video must be ${MAX_EFFECT_SECONDS} seconds or shorter.`;
    const file = await messageFile(ctx, quoted);
    data = await videoEffect(file, tool === 'slow_motion' ? 'slow' : 'smooth', settings.tools);
    mimetype = 'video/mp4';
  }
  await queueMessage(ctx.database.db, {
    workspaceId: session.workspaceId,
    sessionId: session.id,
    to,
    type: tool === 'smooth_video' || tool === 'slow_motion' ? 'video' : 'sticker',
    upload: { data, mimetype },
    uploads: uploadStore(ctx, session.workspaceId, session.id),
    simulate: false,
    maxMediaBytes: await largestFileBytes(ctx, session.workspaceId),
    rules: settings.messaging,
  });
  return null;
}
