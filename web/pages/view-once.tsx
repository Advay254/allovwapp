import { useSearchParams } from 'react-router-dom';
import { VideoPlayer } from '../components/video-player';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { GatewaySessionList, ViewOnceList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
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
import { useCanWrite } from '../lib/use-write-access';

export function ViewOncePage() {
  const { prefix } = runtimeConfig();
  const live = useLiveConnected();
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState('');
  const [params] = useSearchParams();
  const highlight = params.get('capture');
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const items = useQuery({
    queryKey: ['view-once', sessionId],
    queryFn: () => api.get<ViewOnceList>(`/view-once${sessionId ? `?sessionId=${sessionId}` : ''}`),
    refetchInterval: live ? false : 30_000,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/view-once/${id}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['view-once'] }),
  });
  return (
    <>
      <PageHeader
        title="View once"
        helper="WhatsApp now shows view once messages only on your phone, so new ones can no longer be saved here. Files saved earlier stay until they expire."
      />
      <div className="space-y-6">
        <CaptureStrip path="/view-once/diagnostics" noun="view once message" />
        {items.data && !items.data.capturing ? (
          <Banner tone="info" title="Saving is off">
            Switch it on under <Link to={`${prefix}/settings`}>Settings, Data</Link>. Files already
            saved stay until they expire.
          </Banner>
        ) : null}
        {items.data && items.data.capturing && !items.data.storageReady ? (
          <Banner tone="info" title="Nothing can be saved yet">
            Add a bucket under <Link to={`${prefix}/settings`}>Settings, Storage</Link>. Without
            one, view once messages are not kept.
          </Banner>
        ) : null}
        {(sessions.data?.items.length ?? 0) > 1 ? (
          <SelectField
            label="Session"
            info="Shows the captures of this linked number."
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className="max-w-xs"
            options={[
              { value: '', label: 'All sessions' },
              ...(sessions.data?.items ?? []).map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        ) : null}
        {items.isPending ? (
          <CardSkeleton rows={4} />
        ) : items.isError ? (
          <ErrorBlock error={items.error} onRetry={() => void items.refetch()} />
        ) : items.data.items.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
            <p className="font-display text-lg font-semibold">Nothing saved</p>
            <p className="mt-1 text-sm text-muted">
              When someone sends a view once message, it appears here.
            </p>
          </div>
        ) : (
          <Card
            title="View once messages"
            description={`${items.data.items.length} listed until they expire. Files that could not be saved say why.`}
          >
            <ul className="grid gap-4 sm:grid-cols-2">
              {items.data.items.map((item) => {
                const url = `/api/v1/view-once/${item.id}/file`;
                return (
                  <li
                    key={item.id}
                    id={`capture-${item.id}`}
                    ref={(el) => {
                      if (el && item.id === highlight) el.scrollIntoView({ block: 'center' });
                    }}
                    className={`rounded-md border p-3 ${item.id === highlight ? 'border-ink bg-soft-info' : 'border-line'}`}
                  >
                    <p className="mb-2 text-sm font-medium text-ink">
                      {item.senderName ?? `+${item.senderJid.split('@')[0]}`}
                      {item.chatId.endsWith('@g.us') ? ' (in a group)' : ''}
                    </p>
                    {item.hasFile && item.kind === 'image' ? (
                      <img
                        src={url}
                        alt="Saved view once picture"
                        loading="lazy"
                        className="mb-2 max-h-64 w-full rounded-md object-contain"
                      />
                    ) : null}
                    {item.hasFile && item.kind === 'video' ? (
                      <VideoPlayer src={url} className="mb-2 max-h-64 w-full rounded-md" />
                    ) : null}
                    {item.hasFile && item.kind === 'audio' ? (
                      <audio src={url} controls preload="none" className="mb-2 w-full" />
                    ) : null}
                    {item.caption ? (
                      <p className="whitespace-pre-wrap break-words text-sm text-ink">
                        {item.caption}
                      </p>
                    ) : null}
                    {item.failure ? (
                      <p className="mb-2 text-sm text-muted">{item.failure}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3">
                      {item.hasFile ? (
                        <a
                          href={url}
                          download
                          className="inline-flex min-h-11 items-center text-sm"
                        >
                          Download
                        </a>
                      ) : null}
                      {canWrite ? (
                        <Button
                          variant="danger"
                          icon={Trash2}
                          loading={remove.isPending && remove.variables === item.id}
                          onClick={() => remove.mutate(item.id)}
                        >
                          Delete now
                        </Button>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      Received{' '}
                      <time dateTime={item.receivedAt} title={absoluteTime(item.receivedAt)}>
                        {relativeTime(item.receivedAt)}
                      </time>
                      {' · '}expires{' '}
                      <time dateTime={item.expiresAt} title={absoluteTime(item.expiresAt)}>
                        {relativeTime(item.expiresAt)}
                      </time>
                    </p>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
