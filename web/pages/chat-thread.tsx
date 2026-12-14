import { PendingBubbles } from './scheduled-list';
import { ChatInfo } from './chat-info';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, Info, MoreVertical } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChatDto, MessageDto, MessageList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ChatAvatar } from '../components/chat-avatar';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { useLiveConnected, useTyping } from '../lib/live';
import { useCanWrite } from '../lib/use-write-access';
import { Bubble } from './chat-bubble';
import { Composer } from './chat-composer';

const dayLabel = (date: Date): string => {
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000,
  );
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
};

function Separator({ label }: { label: string }) {
  return (
    <li className="my-3 flex justify-center">
      <span className="rounded-md border border-line bg-surface px-3 py-1 text-xs text-muted">
        {label}
      </span>
    </li>
  );
}

export function ChatThread({ chat, onBack }: { chat: ChatDto; onBack: () => void }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const live = useLiveConnected();
  const typing = useTyping(chat.sessionId, chat.chatId);
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [actions, setActions] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [dropped, setDropped] = useState<File | null>(null);
  const [away, setAway] = useState(false);
  /** How many were unread when the chat was opened, for the divider. */
  const [info, setInfo] = useState(false);
  const [unreadAtOpen] = useState(chat.unread);
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const heightBefore = useRef<number | null>(null);
  const stick = useRef(true);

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
  const firstUnread = useMemo(() => {
    const incoming = messages.filter((m) => m.direction === 'inbound');
    return unreadAtOpen > 0 ? (incoming.at(-unreadAtOpen) ?? incoming[0])?.id : undefined;
  }, [messages, unreadAtOpen]);

  const refreshChats = () => void queryClient.invalidateQueries({ queryKey: ['chats'] });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  // Opening a chat marks it read, and so does a new message arriving while it is open.
  const markRead = useMutation({
    mutationFn: () => api.post(`/sessions/${chat.sessionId}/read`, { chatId: chat.chatId }),
    onSuccess: refreshChats,
  });
  useEffect(() => {
    if (chat.unread > 0 && !markRead.isPending) markRead.mutate();
  }, [chat.unread, chat.chatId]);

  const toBottom = () => {
    const root = scrollRef.current;
    if (root) root.scrollTop = root.scrollHeight;
  };
  useLayoutEffect(() => {
    if (stick.current) toBottom();
  }, [messages.length, chat.chatId]);

  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      setMenu(null);
      refresh();
    },
  });
  const pause = useMutation({
    mutationFn: (paused: boolean) =>
      api.post('/chats/pause', { sessionId: chat.sessionId, chatId: chat.chatId, paused }),
    onSuccess: () => {
      setActions(false);
      refreshChats();
    },
  });

  // Older messages load by themselves when the top scrolls into view. The button is the fallback.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = thread;
  useEffect(() => {
    const top = topRef.current;
    const root = scrollRef.current;
    if (!top || !root || !hasNextPage || typeof IntersectionObserver !== 'function') return;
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

  const jump = (id: string) => {
    document.getElementById(`message-${id}`)?.scrollIntoView({ block: 'center' });
    setHighlight(id);
    setTimeout(() => setHighlight(null), 2000);
  };
  const base = `/sessions/${chat.sessionId}/messages`;
  const error = [act.error, pause.error].find((e) => e instanceof ApiError);
  const paused = chat.pausedUntil !== null;
  const sub = chat.isGroup
    ? `Group${chat.memberCount ? ` · ${chat.memberCount} members` : ''}`
    : chat.numberLine;

  return (
    <div
      onDragOver={(event) => canWrite && event.preventDefault()}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0];
        if (!canWrite || !file) return;
        event.preventDefault();
        setDropped(file);
      }}
      // Phones: the open chat fills the screen, so the composer is always in view.
      className={`fixed inset-0 z-40 flex min-w-0 flex-col bg-surface pb-[env(safe-area-inset-bottom)] md:relative md:z-auto ${info ? 'lg:pr-80' : ''} md:h-[calc(100dvh-15rem)] md:min-h-96 md:rounded-lg md:border md:border-line md:pb-0 md:shadow-card`}
    >
      <header className="flex items-center gap-2 rounded-t-lg bg-[#075e54] px-2 py-2 text-white [&_p]:!text-white [&_button]:!text-white [&_button:hover]:bg-[#0b7a6d]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-canvas md:hidden"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <ChatAvatar title={chat.title} group={chat.isGroup} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-base font-semibold text-ink">{chat.title}</p>
          <p className="truncate text-sm text-muted" aria-live="polite">
            {typing ? 'typing…' : sub}
            {paused ? ' · Automation paused' : ''}
          </p>
        </div>
        <button
          type="button"
          aria-label="Contact info and send later"
          onClick={() => setInfo(true)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md"
        >
          <Info className="h-5 w-5" aria-hidden="true" />
        </button>
        {canWrite ? (
          <button
            type="button"
            aria-label="Chat actions"
            aria-expanded={actions}
            onClick={() => setActions(!actions)}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-canvas"
          >
            <MoreVertical className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {info ? (
        <ChatInfo
          sessionId={chat.sessionId}
          chatId={chat.chatId}
          title={chat.title}
          isGroup={chat.isGroup}
          canWrite={canWrite}
          onClose={() => setInfo(false)}
          paused={chat.pausedUntil !== null}
          onPause={(value) => pause.mutate(value)}
          memberCount={chat.memberCount}
          mediaCount={
            messages.filter((m) => ['image', 'video', 'document', 'audio'].includes(m.type)).length
          }
        />
      ) : null}
      {actions ? (
        <div className="flex flex-wrap gap-2 border-b border-line px-3 py-2">
          <Button
            variant="secondary"
            onClick={() => {
              markRead.mutate();
              setActions(false);
            }}
          >
            Mark as read
          </Button>
          <Button
            variant="secondary"
            loading={pause.isPending}
            onClick={() => pause.mutate(!paused)}
          >
            {paused ? 'Resume automation' : 'Pause automation for 1 hour'}
          </Button>
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={(event) => {
            const root = event.currentTarget;
            const far = root.scrollHeight - root.scrollTop - root.clientHeight > 120;
            stick.current = !far;
            setAway(far);
          }}
          // Media that loads late must not leave the newest message out of view.
          onLoadCapture={() => stick.current && toBottom()}
          className="h-full overflow-y-auto bg-[#ece5dd] px-3 py-2"
        >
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
            <ul>
              {messages.map((message, index) => {
                const previous = messages[index - 1];
                const day = dayLabel(new Date(message.createdAt));
                const newDay = !previous || dayLabel(new Date(previous.createdAt)) !== day;
                const first =
                  newDay ||
                  previous?.direction !== message.direction ||
                  previous?.sender !== message.sender ||
                  message.id === firstUnread;
                return [
                  newDay ? <Separator key={`day-${message.id}`} label={day} /> : null,
                  message.id === firstUnread ? (
                    <Separator key="unread" label="Unread messages" />
                  ) : null,
                  <Bubble
                    key={message.id}
                    message={message}
                    chat={chat}
                    first={first}
                    highlighted={highlight === message.id}
                    actions={{
                      canWrite,
                      open: menu === message.id,
                      toggle: () => setMenu(menu === message.id ? null : message.id),
                      react: (emoji) =>
                        act.mutate(() => api.post(`${base}/${message.id}/reaction`, { emoji })),
                      reply: () => {
                        setReplyTo(message);
                        setEditing(null);
                        setMenu(null);
                      },
                      edit: () => {
                        setEditing(message);
                        setReplyTo(null);
                        setMenu(null);
                      },
                      remove: () => act.mutate(() => api.del(`${base}/${message.id}`)),
                      retry: () => act.mutate(() => api.post(`${base}/${message.id}/retry`)),
                      jump,
                    }}
                  />,
                ];
              })}
            </ul>
          )}
        </div>
        {away ? (
          <button
            type="button"
            aria-label="Scroll to the latest message"
            onClick={toBottom}
            className="absolute bottom-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface shadow-pop"
          >
            <ArrowDown className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {error instanceof ApiError ? (
        <div className="px-3 pt-2">
          <Banner tone="warning" title={error.message} />
        </div>
      ) : null}
      <PendingBubbles chatId={chat.chatId} />
      {canWrite ? (
        <Composer
          chat={chat}
          replyTo={replyTo}
          editing={editing}
          dropped={dropped}
          onDone={() => {
            setReplyTo(null);
            setEditing(null);
            stick.current = true;
            refresh();
            refreshChats();
          }}
        />
      ) : null}
    </div>
  );
}
