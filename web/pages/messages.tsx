import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MASK, Masked } from '../lib/masked';
import { ArrowDownLeft, ArrowUpRight, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { GatewaySessionList, MessageDto, MessageList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { absoluteTime, chatLabel, relativeTime } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'neutral'> = {
  queued: 'neutral',
  sent: 'neutral',
  delivered: 'ok',
  read: 'ok',
  failed: 'bad',
};
const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
};

function SendDialog({
  open,
  onClose,
  sessions,
}: {
  open: boolean;
  onClose: () => void;
  sessions: GatewaySessionList['items'];
}) {
  const queryClient = useQueryClient();
  const usable = sessions.filter((session) => session.linked);
  const [sessionId, setSessionId] = useState('');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const chosen = sessionId || usable[0]?.id || '';
  const send = useMutation({
    mutationFn: () =>
      api.post<MessageDto>(`/sessions/${chosen}/messages`, { to, type: 'text', text }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['gw-messages'] });
      setTo('');
      setText('');
      onClose();
    },
  });
  const invalidTo = !/^[1-9][0-9]{6,14}$/.test(to);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalidTo && text.trim() && chosen) send.mutate();
  };
  return (
    <Dialog open={open} onClose={onClose} title="Send a message">
      {usable.length === 0 ? (
        <Banner tone="info" title="No linked session">
          Link a phone to a session first.
        </Banner>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <SelectField
            label="Send from"
            value={chosen}
            options={usable.map((session) => ({ value: session.id, label: session.name }))}
            onChange={(event) => setSessionId(event.target.value)}
          />
          <TextField
            label="To"
            name="to"
            inputMode="numeric"
            value={to}
            maxLength={15}
            placeholder="254712345678"
            error={to && invalidTo ? 'Use digits only, with the country code.' : null}
            helper="Digits only. For files, use the API."
            onChange={(event) => {
              setTo(event.target.value.trim());
              send.reset();
            }}
          />
          <div>
            <label htmlFor="message-text" className="block text-sm font-medium text-ink">
              Message
            </label>
            <textarea
              id="message-text"
              value={text}
              maxLength={4096}
              rows={4}
              onChange={(event) => setText(event.target.value)}
              className="mt-1 w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-base text-ink"
            />
          </div>
          <div aria-live="polite">
            {send.error instanceof ApiError ? (
              <Banner tone="warning" title={send.error.message} />
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              icon={Send}
              loading={send.isPending}
              disabled={invalidTo || !text.trim()}
            >
              Send
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function MessagesPage() {
  const canWrite = useCanWrite();
  const [sessionId, setSessionId] = useState('');
  const [direction, setDirection] = useState('');
  const [status, setStatus] = useState('');
  const [chat, setChat] = useState('');
  const [applied, setApplied] = useState('');
  const [sending, setSending] = useState(false);

  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const messages = useInfiniteQuery({
    queryKey: ['gw-messages', sessionId, direction, status, applied],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '30' });
      if (sessionId) params.set('sessionId', sessionId);
      if (direction) params.set('direction', direction);
      if (status) params.set('status', status);
      if (applied) params.set('chat', applied);
      if (pageParam) params.set('before', pageParam);
      return api.get<MessageList>(`/messages?${params.toString()}`);
    },
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    refetchInterval: 6000,
  });
  const nameOf = new Map((sessions.data?.items ?? []).map((session) => [session.id, session.name]));
  const items = messages.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeader
        title="Messages"
        helper="What this service sent and received. Old messages are removed after the retention period."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Session"
          value={sessionId}
          onChange={(event) => setSessionId(event.target.value)}
          options={[
            { value: '', label: 'All sessions' },
            ...(sessions.data?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
        <SelectField
          label="Direction"
          value={direction}
          onChange={(event) => setDirection(event.target.value)}
          options={[
            { value: '', label: 'Sent and received' },
            { value: 'inbound', label: 'Received' },
            { value: 'outbound', label: 'Sent' },
          ]}
        />
        <SelectField
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          options={[
            { value: '', label: 'Any status' },
            ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setApplied(chat.trim());
          }}
        >
          <TextField
            label="Chat"
            name="chat"
            value={chat}
            placeholder="Part of a number"
            onChange={(event) => setChat(event.target.value)}
          />
        </form>
      </div>
      {canWrite ? (
        <div className="mb-4">
          <Button icon={Send} onClick={() => setSending(true)}>
            Send a message
          </Button>
        </div>
      ) : null}

      {messages.isPending ? (
        <CardSkeleton rows={5} />
      ) : messages.isError ? (
        <ErrorBlock error={messages.error} onRetry={() => void messages.refetch()} />
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
          <p className="font-display text-lg font-semibold">No messages</p>
          <p className="mt-1 text-sm text-muted">
            Messages show up here as they are sent or received.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((message) => {
            const inbound = message.direction === 'inbound';
            const Icon = inbound ? ArrowDownLeft : ArrowUpRight;
            return (
              <li
                key={message.id}
                className="rounded-lg border border-line bg-surface p-4 shadow-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {inbound ? 'Received from' : 'Sent to'}{' '}
                    <span className="font-mono">
                      {message.chatId === MASK ? (
                        <Masked>{MASK}</Masked>
                      ) : (
                        chatLabel(message.chatId)
                      )}
                    </span>
                  </p>
                  {!inbound ? (
                    <StatusPill tone={STATUS_TONE[message.status] ?? 'neutral'}>
                      {STATUS_LABEL[message.status] ?? message.status}
                    </StatusPill>
                  ) : null}
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">
                  {message.type === 'view_once'
                    ? 'A view once message arrived. If saving is on, it is kept for a while under View once.'
                    : (message.text ??
                      (message.type === 'text' ? '' : `A ${message.type} message`))}
                </p>
                {message.deleted ? (
                  <p className="mt-2 inline-block rounded bg-soft-danger px-2 py-1 text-xs font-semibold text-ink">
                    This message was deleted
                    {message.deletedAt ? ` · ${absoluteTime(message.deletedAt)}` : ''}
                  </p>
                ) : null}
                {message.error ? <p className="mt-1 text-sm text-danger">{message.error}</p> : null}
                <p className="mt-2 text-xs text-muted">
                  {nameOf.get(message.sessionId) ?? 'Session'} ·{' '}
                  <time dateTime={message.createdAt} title={absoluteTime(message.createdAt)}>
                    {relativeTime(message.createdAt)}
                  </time>
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {messages.hasNextPage ? (
        <div className="mt-4">
          <Button
            variant="secondary"
            loading={messages.isFetchingNextPage}
            onClick={() => void messages.fetchNextPage()}
          >
            Load older messages
          </Button>
        </div>
      ) : null}
      <SendDialog
        open={sending}
        onClose={() => setSending(false)}
        sessions={sessions.data?.items ?? []}
      />
    </>
  );
}
