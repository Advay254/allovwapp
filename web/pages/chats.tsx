import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatDto, ChatList, GatewaySessionList, SettingsView } from '@allov/shared';
import { Button } from '../components/button';
import { ChatAvatar } from '../components/chat-avatar';
import { ErrorBlock } from '../components/error-block';
import { PageHeader } from '../components/page-header';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { relativeTime } from '../lib/format';
import { retentionLines } from '../lib/retention';
import { useLiveConnected } from '../lib/live';
import { ChatThread } from './chat-thread';

function useDebounced<T>(value: T, ms: number): T {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return out;
}

export function ChatsPage() {
  const live = useLiveConnected();
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const [picked, setPicked] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [open, setOpen] = useState<ChatDto | null>(null);

  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsView>('/settings'),
  });
  const retentionHelper = settings.data
    ? (() => {
        const lines = retentionLines(settings.data.values.retention, settings.data.storageReady);
        const files = settings.data.storageReady ? '' : ` ${lines[lines.length - 1] ?? ''}`;
        return `${lines[0] ?? ''}${files}`;
      })()
    : 'New messages appear as they arrive.';
  const linked = (sessions.data?.items ?? []).filter((item) => item.linked);
  const sessionId = picked || linked[0]?.id || '';

  const chats = useInfiniteQuery({
    queryKey: ['chats', sessionId, q],
    enabled: sessionId !== '',
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<ChatList>(
        `/chats?sessionId=${sessionId}&limit=30${q ? `&q=${encodeURIComponent(q)}` : ''}${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    refetchInterval: live ? false : 15_000,
  });
  const items = chats.data?.pages.flatMap((page) => page.items) ?? [];
  // The open chat follows its row, so the unread badge and the name stay current.
  const current = open
    ? (items.find((item) => item.chatId === open.chatId && item.sessionId === open.sessionId) ??
      open)
    : null;

  return (
    <>
      <PageHeader title="Chats" helper={retentionHelper} />
      {sessions.isPending ? (
        <CardSkeleton rows={3} />
      ) : sessions.isError ? (
        <ErrorBlock error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : linked.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
          <p className="font-display text-lg font-semibold">No linked session</p>
          <p className="mt-1 text-sm text-muted">
            Link a phone number under Sessions to see its chats here.
          </p>
        </div>
      ) : (
        <div className="grid overflow-hidden rounded-lg bg-surface shadow-pop md:min-h-[34rem] md:grid-cols-[19rem_minmax(0,1fr)]">
          <div className={`min-w-0 border-line md:border-r ${current ? 'hidden md:block' : ''}`}>
            <div className="space-y-2 bg-gradient-to-br from-deep to-blue-600 p-3">
              <div role="group" aria-label="Session" className="flex gap-1.5 overflow-x-auto">
                {linked.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === sessionId}
                    onClick={() => {
                      setPicked(item.id);
                      setOpen(null);
                    }}
                    className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${item.id === sessionId ? 'bg-surface text-deep' : 'bg-white/15 text-white'}`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <input
                type="search"
                aria-label="Search chats"
                placeholder="Search chats"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-h-10 w-full rounded-full bg-surface px-4 text-sm text-ink"
              />
            </div>
            {chats.isPending ? (
              <CardSkeleton rows={5} />
            ) : chats.isError ? (
              <ErrorBlock error={chats.error} onRetry={() => void chats.refetch()} />
            ) : items.length === 0 ? (
              <p className="p-4 text-sm text-muted">
                {q
                  ? 'No chat matches that search.'
                  : 'No chats yet. They appear when a message arrives or is sent.'}
              </p>
            ) : (
              <ul className="space-y-0.5 p-2">
                {items.map((chat) => (
                  <li key={chat.chatId}>
                    <button
                      type="button"
                      onClick={() => setOpen(chat)}
                      aria-current={current?.chatId === chat.chatId}
                      className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-canvas ${current?.chatId === chat.chatId ? 'bg-soft-info' : ''}`}
                    >
                      <ChatAvatar title={chat.title} group={chat.isGroup} />
                      <span className="min-w-0 flex-1">
                        <span className="flex justify-between gap-2">
                          <span className="truncate text-sm font-medium text-ink">
                            {chat.title}
                          </span>
                          <time dateTime={chat.lastAt} className="shrink-0 text-xs text-muted">
                            {relativeTime(chat.lastAt)}
                          </time>
                        </span>
                        <span className="block truncate text-sm text-muted">
                          {chat.lastDirection === 'outbound' ? 'You: ' : ''}
                          {chat.lastText ?? '…'}
                        </span>
                      </span>
                      {chat.unread > 0 ? (
                        <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-[#25d366] px-2 text-xs font-semibold text-[#06281c]">
                          <span className="sr-only">Unread: </span>
                          {chat.unread}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {chats.hasNextPage ? (
              <div className="mt-3 text-center">
                <Button
                  variant="secondary"
                  loading={chats.isFetchingNextPage}
                  onClick={() => void chats.fetchNextPage()}
                >
                  Show more
                </Button>
              </div>
            ) : null}
          </div>
          <div
            className={`min-w-0 bg-canvas ${current ? 'p-2' : 'hidden md:flex md:items-center md:justify-center'}`}
          >
            {current ? (
              <ChatThread
                key={`${current.sessionId}|${current.chatId}`}
                chat={current}
                onBack={() => setOpen(null)}
              />
            ) : (
              <div className="text-center text-sm text-muted">
                <Send
                  className="mx-auto mb-3 h-14 w-14 rounded-lg bg-gradient-to-br from-blue-500 to-deep p-3.5 text-white shadow-lg shadow-blue-900/25"
                  aria-hidden="true"
                />
                Pick a chat to read and reply.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
