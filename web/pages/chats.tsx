import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatDto, ChatList, GatewaySessionList, SettingsView } from '@allov/shared';
import { Button } from '../components/button';
import { ChatAvatar } from '../components/chat-avatar';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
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
        <div className="grid gap-4 md:grid-cols-[20rem_1fr]">
          <div className={current ? 'hidden md:block' : ''}>
            <SelectField
              label="Session"
              value={sessionId}
              onChange={(event) => {
                setPicked(event.target.value);
                setOpen(null);
              }}
              options={linked.map((item) => ({ value: item.id, label: item.name }))}
              className="mb-3"
            />
            <div className="relative mb-3">
              <Search
                className="pointer-events-none absolute left-3 top-9 h-4 w-4 text-muted"
                aria-hidden="true"
              />
              <TextField
                label="Search chats"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="[&_input]:pl-9"
              />
            </div>
            {chats.isPending ? (
              <CardSkeleton rows={5} />
            ) : chats.isError ? (
              <ErrorBlock error={chats.error} onRetry={() => void chats.refetch()} />
            ) : items.length === 0 ? (
              <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
                {q
                  ? 'No chat matches that search.'
                  : 'No chats yet. They appear when a message arrives or is sent.'}
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface shadow-card">
                {items.map((chat) => (
                  <li key={chat.chatId}>
                    <button
                      type="button"
                      onClick={() => setOpen(chat)}
                      aria-current={current?.chatId === chat.chatId}
                      className={`flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas ${current?.chatId === chat.chatId ? 'bg-canvas' : ''}`}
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
          <div className={current ? '' : 'hidden md:block'}>
            {current ? (
              <ChatThread
                key={`${current.sessionId}|${current.chatId}`}
                chat={current}
                onBack={() => setOpen(null)}
              />
            ) : (
              <div className="rounded-lg border border-line bg-surface p-8 text-center text-sm text-muted shadow-card">
                Pick a chat to read and reply.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
