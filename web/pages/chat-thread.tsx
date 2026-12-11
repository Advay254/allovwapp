import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Paperclip, Pencil, Reply, Send, SmilePlus, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ChatDto, MessageDto, MessageList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { relativeTime } from '../lib/format';
import { useLiveConnected, useTyping } from '../lib/live';
import { useCanWrite } from '../lib/use-write-access';

const QUICK = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F62E}', '\u{1F64F}', '\u{1F44F}'];
const EDIT_MS = 15 * 60 * 1000;

const recipientOf = (chatId: string): string =>
  chatId.endsWith('@g.us') ? chatId : (chatId.split('@')[0] ?? chatId);

function Reactions({ meta }: { meta: MessageDto['meta'] }) {
  const reactions = (meta?.['reactions'] ?? null) as Record<string, string> | null;
  const list = reactions ? Object.values(reactions) : [];
  if (list.length === 0) return null;
  return (
    <span
      className="mt-1 inline-flex gap-1 rounded-full bg-canvas px-2 py-0.5 text-sm"
      aria-label={`Reactions: ${list.join(' ')}`}
    >
      {list.join(' ')}
    </span>
  );
}

function Body({ message, sessionId }: { message: MessageDto; sessionId: string }) {
  if (message.deletedAt)
    return <p className="text-sm italic text-muted">This message was deleted.</p>;
  const url = `/api/v1/sessions/${sessionId}/messages/${message.id}/media`;
  return (
    <>
      {message.type === 'image' && message.hasMedia ? (
        <img src={url} alt="Received" loading="lazy" className="mb-1 max-h-64 rounded-md" />
      ) : null}
      {message.type === 'video' && message.hasMedia ? (
        <video src={url} controls preload="none" className="mb-1 max-h-64 rounded-md" />
      ) : null}
      {(message.type === 'audio' || message.type === 'voice') && message.hasMedia ? (
        <audio src={url} controls preload="none" className="mb-1 max-w-full" />
      ) : null}
      {message.type === 'document' && message.hasMedia ? (
        <a href={url} download className="mb-1 inline-flex min-h-11 items-center text-sm">
          {message.mediaFilename ?? 'Download file'}
        </a>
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
      {message.type === 'sticker' ? <p className="text-sm text-muted">Sticker</p> : null}
      {message.type === 'view_once' ? (
        <p className="text-sm italic text-muted">
          A view once message. If saving is on, it is kept for a while under View once.
        </p>
      ) : null}
      {message.text && !['contact', 'location'].includes(message.type) ? (
        <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
      ) : null}
    </>
  );
}

export function ChatThread({ chat, onBack }: { chat: ChatDto; onBack: () => void }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const live = useLiveConnected();
  const typing = useTyping(chat.sessionId, chat.chatId);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const key = ['thread', chat.sessionId, chat.chatId];
  const thread = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<MessageList>(
        `/chats/messages?sessionId=${chat.sessionId}&chatId=${encodeURIComponent(chat.chatId)}${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    refetchInterval: live ? false : 10_000,
  });
  const messages = useMemo(
    () => (thread.data ? thread.data.pages.flatMap((page) => page.items).reverse() : []),
    [thread.data],
  );

  // Opening a chat marks it read, and so does a new message arriving while it is open.
  const unread = chat.unread;
  const markRead = useMutation({
    mutationFn: () => api.post(`/sessions/${chat.sessionId}/read`, { chatId: chat.chatId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['chats'] }),
  });
  useEffect(() => {
    if (unread > 0 && !markRead.isPending) markRead.mutate();
  }, [unread, chat.chatId]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, chat.chatId]);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const send = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/sessions/${chat.sessionId}/messages/${editing.id}`, { text: text.trim() })
        : api.post(`/sessions/${chat.sessionId}/messages`, {
            to: recipientOf(chat.chatId),
            text: text.trim(),
            ...(replyTo ? { replyTo: replyTo.id } : {}),
          }),
    onSuccess: () => {
      setText('');
      setReplyTo(null);
      setEditing(null);
      refresh();
    },
  });
  const attach = useMutation({
    mutationFn: (file: File) => {
      const kind = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'document';
      const query = new URLSearchParams({
        to: recipientOf(chat.chatId),
        type: kind,
        fileName: file.name.slice(0, 200),
      });
      if (text.trim()) query.set('caption', text.trim().slice(0, 1024));
      if (replyTo) query.set('replyTo', replyTo.id);
      return api.upload(`/sessions/${chat.sessionId}/messages/upload?${query.toString()}`, file);
    },
    onSuccess: () => {
      setText('');
      setReplyTo(null);
      refresh();
    },
  });
  const react = useMutation({
    mutationFn: (v: { id: string; emoji: string }) =>
      api.post(`/sessions/${chat.sessionId}/messages/${v.id}/reaction`, { emoji: v.emoji }),
    onSuccess: () => {
      setMenu(null);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/sessions/${chat.sessionId}/messages/${id}`),
    onSuccess: () => {
      setMenu(null);
      refresh();
    },
  });

  // Older messages load by themselves when the top of the list scrolls into view. The button stays as a fallback.
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const heightBefore = useRef<number | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = thread;
  useEffect(() => {
    const top = topRef.current;
    const root = scrollRef.current;
    if (!top || !root || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) {
          heightBefore.current = root.scrollHeight;
          void fetchNextPage();
        }
      },
      { root, rootMargin: '120px 0px 0px 0px' },
    );
    observer.observe(top);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, messages.length]);
  // Keep the reader where they were when older messages are added above.
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (root && heightBefore.current !== null && !isFetchingNextPage) {
      root.scrollTop += root.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    }
  }, [messages.length, isFetchingNextPage]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) send.mutate();
  };
  const error = [send.error, attach.error, react.error, remove.error].find(
    (e) => e instanceof ApiError,
  );

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-96 flex-col rounded-lg border border-line bg-surface shadow-card md:h-[calc(100dvh-11rem)]">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-canvas md:hidden"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <p className="truncate font-display text-base font-semibold text-ink">
            {chat.name ?? chat.chatId.split('@')[0]}
          </p>
          <p className="text-sm text-muted" aria-live="polite">
            {typing ? 'typing…' : chat.isGroup ? 'Group' : `+${chat.chatId.split('@')[0]}`}
          </p>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {thread.hasNextPage ? <div ref={topRef} aria-hidden="true" className="h-px" /> : null}
        {thread.hasNextPage ? (
          <div className="mb-3 text-center">
            <Button
              variant="secondary"
              loading={thread.isFetchingNextPage}
              onClick={() => void thread.fetchNextPage()}
            >
              Older messages
            </Button>
          </div>
        ) : null}
        {thread.isPending ? (
          <CardSkeleton rows={4} />
        ) : thread.isError ? (
          <ErrorBlock error={thread.error} onRetry={() => void thread.refetch()} />
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No messages kept for this chat.</p>
        ) : (
          <ul className="space-y-2">
            {messages.map((message) => {
              const mine = message.direction === 'outbound';
              const recent =
                Date.now() - new Date(message.sentAt ?? message.createdAt).getTime() < EDIT_MS;
              return (
                <li key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-lg border px-3 py-2 ${mine ? 'border-brand bg-soft-ok' : 'border-line bg-canvas'}`}
                  >
                    {message.quotedProviderId ? (
                      <p className="mb-1 border-l-2 border-line-strong pl-2 text-xs text-muted">
                        In reply to an earlier message
                      </p>
                    ) : null}
                    <Body message={message} sessionId={chat.sessionId} />
                    <Reactions meta={message.meta} />
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      <time dateTime={message.createdAt}>{relativeTime(message.createdAt)}</time>
                      {message.editedAt ? <span>edited</span> : null}
                      {mine ? <span>{message.status}</span> : null}
                      {message.error ? <span className="text-danger">{message.error}</span> : null}
                    </p>
                    {canWrite && !message.deletedAt && message.providerMessageId ? (
                      <div className="mt-1">
                        <button
                          type="button"
                          onClick={() => setMenu(menu === message.id ? null : message.id)}
                          aria-expanded={menu === message.id}
                          className="inline-flex min-h-11 items-center gap-1 text-xs text-link"
                        >
                          <SmilePlus className="h-4 w-4" aria-hidden="true" /> Actions
                        </button>
                        {menu === message.id ? (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {QUICK.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                aria-label={`React ${emoji}`}
                                onClick={() => react.mutate({ id: message.id, emoji })}
                                className="h-11 w-11 rounded-md border border-line text-lg hover:bg-canvas"
                              >
                                {emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo(message);
                                setEditing(null);
                                setMenu(null);
                              }}
                              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-3 text-sm"
                            >
                              <Reply className="h-4 w-4" aria-hidden="true" />
                              Reply
                            </button>
                            {mine && message.type === 'text' && recent ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditing(message);
                                  setReplyTo(null);
                                  setText(message.text ?? '');
                                  setMenu(null);
                                }}
                                className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-3 text-sm"
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                Edit
                              </button>
                            ) : null}
                            {mine ? (
                              <button
                                type="button"
                                onClick={() => remove.mutate(message.id)}
                                className="inline-flex min-h-11 items-center gap-1 rounded-md border border-danger px-3 text-sm text-danger"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                Delete for everyone
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div ref={endRef} />
      </div>

      {canWrite ? (
        <form onSubmit={submit} className="border-t border-line p-3" noValidate>
          {replyTo || editing ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-md bg-canvas px-3 py-1 text-sm text-muted">
              <span className="truncate">
                {editing ? 'Editing your message' : `Replying to: ${replyTo?.text ?? 'a message'}`}
              </span>
              <button
                type="button"
                aria-label="Cancel"
                onClick={() => {
                  setReplyTo(null);
                  setEditing(null);
                  setText('');
                }}
                className="inline-flex h-11 w-11 items-center justify-center"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <div aria-live="polite">
            {error instanceof ApiError ? (
              <div className="mb-2">
                <Banner tone="danger" title={error.message} />
              </div>
            ) : null}
          </div>
          <div className="flex items-end gap-2">
            <input
              id="attach-file"
              type="file"
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) attach.mutate(file);
                event.target.value = '';
              }}
            />
            <label
              htmlFor="attach-file"
              aria-label="Attach a file"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line-strong hover:bg-canvas"
            >
              <Paperclip className="h-5 w-5" aria-hidden="true" />
            </label>
            <label htmlFor="composer" className="sr-only">
              Message
            </label>
            <textarea
              id="composer"
              rows={1}
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={4096}
              placeholder="Write a message"
              className="max-h-32 min-h-11 flex-1 rounded-md border border-line-strong bg-surface px-3 py-2 text-base"
            />
            <Button type="submit" icon={Send} loading={send.isPending} disabled={!text.trim()}>
              {editing ? 'Save' : 'Send'}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
