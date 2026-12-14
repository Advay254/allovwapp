import { useQuery } from '@tanstack/react-query';
import { VideoPlayer } from '../components/video-player';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { GatewaySessionList, StatusList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Card } from '../components/card';
import { ErrorBlock } from '../components/error-block';
import { CaptureStrip } from '../components/capture-strip';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { absoluteTime, relativeTime } from '../lib/format';
import { useLiveConnected } from '../lib/live';
import { useState } from 'react';

export function StatusesPage() {
  const { prefix } = runtimeConfig();
  const live = useLiveConnected();
  const [sessionId, setSessionId] = useState('');
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  // The open person and status live in the address, so the phone's back button steps out.
  const [params, setParams] = useSearchParams();
  const statuses = useQuery({
    queryKey: ['statuses', sessionId],
    queryFn: () => api.get<StatusList>(`/statuses${sessionId ? `?sessionId=${sessionId}` : ''}`),
    refetchInterval: live ? false : 30_000,
  });
  const nameOf = (name: string | null, jid: string) => name ?? `+${jid.split('@')[0]}`;
  const group = statuses.data?.groups.find((g) => g.senderJid === params.get('person'));
  const item = group?.items.find((i) => i.id === params.get('status'));
  return (
    <>
      <PageHeader
        title="Statuses"
        helper="Statuses your contacts post are kept until they expire, so you can see them after the phone lets them go."
      />
      <div className="space-y-6">
        <CaptureStrip path="/statuses/diagnostics" noun="status" />
        {statuses.data && !statuses.data.storageReady ? (
          <Banner tone="info" title="Files are not being kept">
            Add a bucket under <Link to={`${prefix}/settings`}>Settings, Storage</Link> to keep
            status pictures and videos. Text statuses are listed either way.
          </Banner>
        ) : null}
        {(sessions.data?.items.length ?? 0) > 1 ? (
          <SelectField
            label="Session"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className="max-w-xs"
            options={[
              { value: '', label: 'All sessions' },
              ...(sessions.data?.items ?? []).map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        ) : null}
        {statuses.isPending ? (
          <CardSkeleton rows={4} />
        ) : statuses.isError ? (
          <ErrorBlock error={statuses.error} onRetry={() => void statuses.refetch()} />
        ) : statuses.data.groups.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
            <p className="font-display text-lg font-semibold">No statuses yet</p>
            <p className="mt-1 text-sm text-muted">
              When a contact posts a status, it appears here.
            </p>
          </div>
        ) : !group ? (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface shadow-card">
            {statuses.data.groups.map((g) => (
              <li key={g.senderJid}>
                <button
                  type="button"
                  onClick={() => setParams({ person: g.senderJid })}
                  className="flex min-h-16 w-full items-center gap-3 p-3 text-left"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-ok font-semibold"
                  >
                    {nameOf(g.senderName, g.senderJid).slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">
                      {nameOf(g.senderName, g.senderJid)}
                    </span>
                    <span className="block text-sm text-muted">
                      {g.items.length} {g.items.length === 1 ? 'status' : 'statuses'}, latest{' '}
                      {relativeTime(g.latestAt)}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Card
            title={nameOf(group.senderName, group.senderJid)}
            description={`Latest ${relativeTime(group.latestAt)}`}
          >
            <button
              type="button"
              onClick={() => setParams(item ? { person: group.senderJid } : {})}
              className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-link"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {item ? 'All their statuses' : 'All people'}
            </button>
            {item ? (
              <div>
                {item.hasFile && item.type === 'image' ? (
                  <img
                    src={`/api/v1/statuses/${item.id}/file`}
                    alt="Status picture"
                    loading="lazy"
                    className="mb-2 max-h-[70vh] w-full rounded-md object-contain"
                  />
                ) : null}
                {item.hasFile && item.type === 'video' ? (
                  <VideoPlayer
                    src={`/api/v1/statuses/${item.id}/file`}
                    className="mb-2 max-h-[70vh] w-full rounded-md"
                  />
                ) : null}
                {!item.hasFile && item.type !== 'text' ? (
                  <p className="mb-2 text-sm text-muted">
                    The {item.type} file was not kept. {item.failure}
                  </p>
                ) : null}
                {item.text ? (
                  <p className="whitespace-pre-wrap break-words text-sm text-ink">{item.text}</p>
                ) : null}
                {item.hasFile ? (
                  <a
                    href={`/api/v1/statuses/${item.id}/file`}
                    download
                    className="inline-flex min-h-11 items-center text-sm"
                  >
                    Download
                  </a>
                ) : null}
                <p className="mt-2 text-xs text-muted">
                  Posted{' '}
                  <time dateTime={item.postedAt} title={absoluteTime(item.postedAt)}>
                    {relativeTime(item.postedAt)}
                  </time>
                  {' · '}expires{' '}
                  <time dateTime={item.expiresAt} title={absoluteTime(item.expiresAt)}>
                    {relativeTime(item.expiresAt)}
                  </time>
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {group.items.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => setParams({ person: group.senderJid, status: entry.id })}
                      className="flex min-h-16 w-full items-center gap-3 py-2 text-left"
                    >
                      {entry.hasFile && entry.type === 'image' ? (
                        <img
                          src={`/api/v1/statuses/${entry.id}/file`}
                          alt=""
                          loading="lazy"
                          className="h-12 w-12 shrink-0 rounded-md object-cover"
                        />
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-ink">
                          {entry.text ?? `${entry.type} status`}
                        </span>
                        <span className="block text-xs text-muted">
                          Posted {relativeTime(entry.postedAt)}
                        </span>
                      </span>
                      <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
