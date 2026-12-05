import type { SendableType } from '@allov/shared';
import { parseRecipient } from '../lib/phone.js';
import { AppError } from '../lib/app-error.js';
import { limiter } from '../http/rate-limit.js';
import { readChat, reactTo } from '../messages/message-actions.js';
import { queueMessage } from '../messages/message-service.js';
import { render } from './flow-resolve.js';
import { FlowStepError, type NodeExecutor, type RunState } from './flow-types.js';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function sessionFor(config: Record<string, unknown>, run: RunState): string {
  const id = render(str(config['sessionId']), run).trim() || run.trigger.sessionId;
  if (!id) {
    throw new FlowStepError(
      'no_session',
      'This step does not know which session to use. Choose one in the step, or limit the flow to a session.',
    );
  }
  return id;
}

/** Turns refusals from the shared send path into step failures with a plain hint. */
function asStepError(err: unknown): never {
  if (err instanceof AppError) {
    const never = [
      'duplicate_message',
      'bulk_message_blocked',
      'invalid_phone_number',
      'session_not_linked',
      'validation_failed',
      'media_too_large',
      'media_unsupported',
      'url_not_allowed',
    ].includes(err.code);
    const retryable =
      !never && ['session_not_connected', 'rate_limited', 'media_fetch_failed'].includes(err.code);
    throw new FlowStepError(err.code, err.message, retryable);
  }
  throw err;
}

export const sendNode: NodeExecutor = async (_node, config, run) => {
  const sessionId = sessionFor(config, run);
  const toText =
    config['to'] === 'custom' ? render(str(config['recipient']), run).trim() : run.trigger.chatId;
  if (!toText)
    throw new FlowStepError(
      'no_recipient',
      'There is no chat to reply to. This flow does not start from a message, so choose a recipient.',
    );
  const to = parseRecipient(toText);
  if (!to) {
    throw new FlowStepError(
      'invalid_phone_number',
      'The recipient must be digits with the country code, or a group address.',
    );
  }
  const type = (str(config['type']) || 'text') as SendableType;
  const text = render(str(config['text']), run);
  const preview = { to: to.chatId, type, text: text || undefined };
  if (run.mode === 'test_dry')
    return { output: { ...preview, sent: false }, note: 'Test run: the message was not sent.' };
  const settings = run.services.settings;
  const hit = limiter.hit(`send:${sessionId}`, settings.security.sessionSendPerMinute);
  if (!hit.allowed) {
    throw new FlowStepError(
      'rate_limited',
      `This session has reached its send limit. Try again in ${hit.resetSeconds} seconds.`,
      true,
    );
  }
  const lat = Number(render(str(config['latitude']), run));
  const lon = Number(render(str(config['longitude']), run));
  try {
    const { message } = await queueMessage(run.services.ctx.database.db, {
      workspaceId: run.workspaceId,
      sessionId,
      to,
      type,
      text: type === 'text' ? text : undefined,
      caption: text || undefined,
      url: render(str(config['url']), run) || undefined,
      fileName: render(str(config['fileName']), run) || undefined,
      latitude: type === 'location' ? lat : undefined,
      longitude: type === 'location' ? lon : undefined,
      placeName: render(str(config['placeName']), run) || undefined,
      contact:
        type === 'contact'
          ? {
              name: render(str(config['contactName']), run),
              phone: render(str(config['contactPhone']), run),
            }
          : undefined,
      simulate: true,
      maxMediaBytes: run.services.ctx.config.maxMediaBytes,
      rules: settings.messaging,
    });
    return { output: { ...preview, sent: true, messageId: message.id } };
  } catch (err) {
    return asStepError(err);
  }
};

export const reactNode: NodeExecutor = async (_node, config, run) => {
  const sessionId = sessionFor(config, run);
  const emoji = render(str(config['emoji']), run).trim();
  const messageId =
    config['target'] === 'custom'
      ? render(str(config['messageId']), run).trim()
      : String(run.trigger.data['messageId'] ?? '');
  if (!messageId) throw new FlowStepError('no_message', 'There is no message to react to.');
  if (run.mode === 'test_dry')
    return { output: { emoji, reacted: false }, note: 'Test run: no reaction was sent.' };
  try {
    await reactTo(run.services.ctx, run.workspaceId, sessionId, messageId, emoji);
  } catch (err) {
    return asStepError(err);
  }
  return { output: { emoji, reacted: true } };
};

export const markReadNode: NodeExecutor = async (_node, config, run) => {
  const sessionId = sessionFor(config, run);
  const chatId = run.trigger.chatId;
  if (!chatId)
    throw new FlowStepError(
      'no_chat',
      'Mark as read needs a flow that starts from a chat message.',
    );
  if (run.mode === 'test_dry')
    return { output: { marked: 0 }, note: 'Test run: nothing was marked as read.' };
  try {
    return { output: await readChat(run.services.ctx, run.workspaceId, sessionId, chatId) };
  } catch (err) {
    return asStepError(err);
  }
};
