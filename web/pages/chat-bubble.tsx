import { useQuery } from '@tanstack/react-query';
import { absoluteTime } from '../lib/format';
import { Masked } from '../lib/masked';
import {
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Pencil,
  Reply,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ChatDto, MessageDto, ViewOnceList } from '@allov/shared';
import { ChatAvatar } from '../components/chat-avatar';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { MediaFile } from './chat-media';

const QUICK = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F62E}', '\u{1F64F}', '\u{1F44F}'];
const EDIT_MS = 15 * 60 * 1000;
/** Existing text colours only. The same sender always gets the same one. */
const SENDER_COLOURS = ['text-link', 'text-brand-text', 'text-tech', 'text-danger', 'text-ink'];

export const senderColour = (key: string): string => {
  let sum = 0;
  for (const char of key) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
  return SENDER_COLOURS[sum % SENDER_COLOURS.length] ?? 'text-ink';
};

const MEDIA_LABEL: Record<string, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Voice note',
  voice: 'Voice note',
  document: 'Document',
  sticker: 'Sticker',
  view_once: 'View once',
  location: 'Location',
  contact: 'Contact',
};

const VIEW_ONCE_LABEL: Record<string, string> = {
  image: 'View once photo',
  video: 'View once video',
  audio: 'View once voice note',
};

const mediaUrl = (sessionId: string, id: string) =>
  `/api/v1/sessions/${sessionId}/messages/${id}/media`;

/** A view once message in a chat: what it was, whether it was saved, and a link to the saved file. */
function ViewOnce({ message, chat }: { message: MessageDto; chat: ChatDto }) {
  const { prefix } = runtimeConfig();
  const captures = useQuery({
    queryKey: ['view-once', 'chat', chat.sessionId, chat.chatId],
    queryFn: () =>
      api.get<ViewOnceList>(
        `/view-once?sessionId=${chat.sessionId}&chatId=${encodeURIComponent(chat.chatId)}`,
      ),
  });
  const capture = captures.data?.items.find(
    (item) => item.providerMessageId === message.providerMessageId,
  );
  const state = !captures.data
    ? ''
    : capture
      ? capture.hasFile
        ? 'Saved'
        : (capture.failure ?? 'Not saved')
      : 'WhatsApp did not send the file to this gateway. Reply to it on your phone to save it. If you already did, it may have expired.';
  return (
    <div className="text-sm">
      <p className="font-medium text-ink">
        {capture ? (VIEW_ONCE_LABEL[capture.kind] ?? 'View once message') : 'View once message'}
      </p>
      {capture?.caption ? <p className="mt-1 whitespace-pre-wrap">{capture.caption}</p> : null}
      <p className="mt-1 text-xs text-muted">{state}</p>
      {capture ? (
        <Link
          to={`${prefix}/view-once?capture=${capture.id}`}
          className="inline-flex min-h-11 items-center text-sm text-link"
        >
          Open
        </Link>
      ) : null}
    </div>
  );
}

function Body({ message, chat }: { message: MessageDto; chat: ChatDto }) {
  const kept = message.deletedAt !== null && (message.text !== null || message.hasMedia);
  if (message.deletedAt && !kept)
    return <p className="text-sm italic text-muted">This message was deleted.</p>;
  const withFile = ['image', 'sticker', 'video', 'audio', 'voice', 'document'];
  return (
    <>
      {message.hasMedia && withFile.includes(message.type) ? (
        <MediaFile message={message} url={mediaUrl(chat.sessionId, message.id)} />
      ) : null}
      {message.type === 'location' && message.meta ? (
        <p className="text-sm">
          Location: {String(message.meta['name'] ?? '')} ({String(message.meta['latitude'])},{' '}
          {String(message.meta['longitude'])})
        </p>
      ) : null}
      {message.type === 'contact' && message.meta ? (
        <p className="text-sm">
          Contact: {String(message.meta['name'] ?? '')} {String(message.meta['phone'] ?? '')}
        </p>
      ) : null}
      {message.type === 'view_once' ? <ViewOnce message={message} chat={chat} /> : null}
      {message.deletedAt ? (
        <p className="mb-1 rounded bg-soft-danger px-2 py-1 text-xs font-semibold text-ink">
          This message was deleted · {absoluteTime(message.deletedAt)}
        </p>
      ) : null}
      {message.text && !['contact', 'location'].includes(message.type) ? (
        <p className="whitespace-pre-wrap break-words text-sm">
          <Masked>{message.text}</Masked>
        </p>
      ) : null}
    </>
  );
}

function Quote({
  message,
  chat,
  onJump,
}: {
  message: MessageDto;
  chat: ChatDto;
  onJump: (id: string) => void;
}) {
  if (!message.quotedProviderId) return null;
  const quoted = message.quoted;
  const label = quoted ? (quoted.text ?? MEDIA_LABEL[quoted.type] ?? 'Message') : null;
  const target = quoted?.messageId ?? null;
  return (
    <button
      type="button"
      disabled={!target}
      onClick={() => target && onJump(target)}
      className="mb-1 flex min-h-11 w-full min-w-40 items-center gap-2 rounded-md border-l-4 border-brand bg-canvas px-2 py-1 text-left"
    >
      <span className="min-w-0 flex-1">
        {quoted ? (
          <span className={`block text-xs font-semibold ${senderColour(quoted.senderName)}`}>
            {quoted.senderName}
          </span>
        ) : null}
        <span className="block truncate text-xs text-muted">
          {target ? label : 'Original message not available'}
        </span>
        {!target && label ? (
          <span className="block truncate text-xs text-muted">{label}</span>
        ) : null}
      </span>
      {target && quoted?.type === 'image' ? (
        <img
          src={mediaUrl(chat.sessionId, target)}
          alt=""
          loading="lazy"
          className="h-10 w-10 shrink-0 rounded-sm object-cover"
        />
      ) : null}
    </button>
  );
}

function Ticks({ status }: { status: MessageDto['status'] }) {
  const label = { queued: 'Waiting', sent: 'Sent', delivered: 'Delivered', read: 'Read' }[
    status as 'sent'
  ];
  if (!label) return null;
  const Icon = status === 'queued' ? Clock : status === 'sent' ? Check : CheckCheck;
  return (
    <span className={status === 'read' ? 'text-link' : 'text-muted'} title={label}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** The small pointed corner of the first bubble of a run. */
function Tail({ mine }: { mine: boolean }) {
  return (
    <svg
      viewBox="0 0 8 10"
      aria-hidden="true"
      className={`absolute top-0 h-2.5 w-2 ${mine ? '-right-2 text-soft-ok' : '-left-2 -scale-x-100 text-surface'}`}
    >
      <path d="M0 0H8L0 10Z" fill="currentColor" />
    </svg>
  );
}

export interface BubbleActions {
  canWrite: boolean;
  open: boolean;
  toggle: () => void;
  react: (emoji: string) => void;
  reply: () => void;
  edit: () => void;
  remove: () => void;
  retry: () => void;
  jump: (id: string) => void;
}

export function Bubble({
  message,
  chat,
  first,
  highlighted,
  actions,
}: {
  message: MessageDto;
  chat: ChatDto;
  /** The first of a run from one sender: it gets the tail, and in a group the name and avatar. */
  first: boolean;
  highlighted: boolean;
  actions: BubbleActions;
}) {
  const mine = message.direction === 'outbound';
  const group = chat.isGroup && !mine;
  const sender = message.senderName ?? 'Unknown contact';
  const reactions = Object.values((message.meta?.['reactions'] ?? {}) as Record<string, string>);
  const recent = Date.now() - new Date(message.sentAt ?? message.createdAt).getTime() < EDIT_MS;
  const failed = message.status === 'failed';
  return (
    <li
      id={`message-${message.id}`}
      className={`flex items-start gap-2 ${mine ? 'justify-end' : 'justify-start'} ${first ? 'mt-3' : 'mt-1'}`}
    >
      {group ? (
        first ? (
          <ChatAvatar title={sender} small />
        ) : (
          <span className="w-8 shrink-0" aria-hidden="true" />
        )
      ) : null}
      <div className="flex min-w-0 max-w-[85%] flex-col">
        <div
          className={`relative max-w-full rounded-lg border px-3 py-1.5 ${mine ? 'self-end border-[#c5e8ae] bg-[#dcf8c6]' : 'self-start border-line bg-surface'} ${first ? (mine ? '!rounded-tr-none' : '!rounded-tl-none') : ''} ${first ? (mine ? 'rounded-tr-none' : 'rounded-tl-none') : ''} ${highlighted ? 'ring-2 ring-accent' : ''}`}
        >
          {first ? <Tail mine={mine} /> : null}
          {group && first ? (
            <p className={`text-xs font-semibold ${senderColour(message.sender ?? sender)}`}>
              {sender}
            </p>
          ) : null}
          <Quote message={message} chat={chat} onJump={actions.jump} />
          <Body message={message} chat={chat} />
          <p className="flex items-center justify-end gap-1 text-xs text-muted">
            {message.editedAt ? <span>edited</span> : null}
            <time dateTime={message.createdAt}>
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
            {mine ? <Ticks status={message.status} /> : null}
            {actions.canWrite && !message.deletedAt && message.providerMessageId ? (
              <button
                type="button"
                onClick={actions.toggle}
                aria-expanded={actions.open}
                aria-label="Message actions"
                className="-my-2 -mr-3 inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-canvas"
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </p>
        </div>
        {reactions.length > 0 ? (
          <p
            className={`-mt-1 rounded-full border border-line bg-surface px-2 text-sm ${mine ? 'self-end' : 'self-start'}`}
            aria-label={`Reactions: ${reactions.join(' ')}`}
          >
            {reactions.join(' ')}
          </p>
        ) : null}
        {failed ? (
          <div className="mt-1 self-end text-right text-xs">
            <p className="flex items-center justify-end gap-1 text-danger">
              <TriangleAlert className="h-4 w-4" aria-hidden="true" />
              Not sent
            </p>
            {message.error ? <p className="text-muted">{message.error}</p> : null}
            {actions.canWrite ? (
              <button
                type="button"
                onClick={actions.retry}
                className="inline-flex min-h-11 items-center gap-1 text-sm text-link"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Retry
              </button>
            ) : null}
          </div>
        ) : null}
        {actions.open ? (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {QUICK.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React ${emoji}`}
                onClick={() => actions.react(emoji)}
                className="h-11 w-11 rounded-md border border-line bg-surface text-lg"
              >
                {emoji}
              </button>
            ))}
            <ActionButton icon={Reply} label="Reply" onClick={actions.reply} />
            {mine && message.type === 'text' && recent ? (
              <ActionButton icon={Pencil} label="Edit" onClick={actions.edit} />
            ) : null}
            {mine ? (
              <ActionButton icon={Trash2} label="Delete for everyone" onClick={actions.remove} />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Reply;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-surface px-3 text-sm"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
}
