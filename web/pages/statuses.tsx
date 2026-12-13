import { useQuery } from '@tanstack/react-query';
import { VideoPlayer } from '../components/video-player';
import { Link } from 'react-router-dom';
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
  const statuses = useQuery({
    queryKey: ['statuses', sessionId],
    queryFn: () => api.get<StatusList>(`/statuses${sessionId ? `?sessionId=${sessionId}` : ''}`),
    refetchInterval: live ? false : 30_000,
  });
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
        ) : (
          statuses.data.groups.map((group) => (
            <Card
              key={group.senderJid}
              title={group.senderName ?? `+${group.senderJid.split('@')[0]}`}
              description={`Latest ${relativeTime(group.latestAt)}`}
            >
              <ul className="grid gap-4 sm:grid-cols-2">
                {group.items.map((item) => (
                  <li key={item.id} className="rounded-md border border-line p-3">
                    {item.hasFile && item.type === 'image' ? (
                      <img
                        src={`/api/v1/statuses/${item.id}/file`}
                        alt="Status picture"
                        loading="lazy"
                        className="mb-2 max-h-64 w-full rounded-md object-contain"
                      />
                    ) : null}
                    {item.hasFile && item.type === 'video' ? (
                      <VideoPlayer
                        src={`/api/v1/statuses/${item.id}/file`}
                        className="mb-2 max-h-64 w-full rounded-md"
                      />
                    ) : null}
                    {!item.hasFile && item.type !== 'text' ? (
                      <p className="mb-2 text-sm text-muted">
                        The {item.type} file was not kept. {item.failure}
                      </p>
                    ) : null}
                    {item.text ? (
                      <p className="whitespace-pre-wrap break-words text-sm text-ink">
                        {item.text}
                      </p>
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
                  </li>
                ))}
              </ul>
            </Card>
          ))
        )}
      </div>
    </>
  );
}
