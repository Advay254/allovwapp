import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Music, Play } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { GatewaySessionList, StatusItem, StatusList } from '@allov/shared';
import { Banner } from '../components/banner';
import { CaptureStrip } from '../components/capture-strip';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { PageHeader } from '../components/page-header';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { VideoPlayer } from '../components/video-player';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { relativeTime } from '../lib/format';
import { useLiveConnected } from '../lib/live';
import { StatusScheduler } from './status-scheduler';

const KINDS = [
  ['all', 'All'],
  ['image', 'Images'],
  ['video', 'Videos'],
  ['text', 'Text'],
  ['audio', 'Audio'],
] as const;

const file = (id: string) => `/api/v1/statuses/${id}/file`;
const thumb = (id: string) => `/api/v1/statuses/${id}/thumb`;
const nameOf = (name: string | null, jid: string) => name ?? `+${jid.split('@')[0]}`;

/** A square preview. Only the small picture is loaded, never the video itself. */
function Preview({ item }: { item: StatusItem }) {
  const [broken, setBroken] = useState(false);
  if (item.hasFile && (item.type === 'image' || item.type === 'video') && !broken) {
    return (
      <>
        <img
          src={thumb(item.id)}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
        {item.type === 'video' ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-black/55 p-3 text-white">
              <Play className="h-5 w-5 fill-white" aria-hidden="true" />
            </span>
          </span>
        ) : null}
      </>
    );
  }
  return (
    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-deep to-blue-600 p-2 text-center text-xs font-semibold text-white">
      {item.type === 'audio' ? (
        <Music className="h-8 w-8" aria-hidden="true" />
      ) : (
        <span className="line-clamp-5 break-words">{item.text ?? `${item.type} status`}</span>
      )}
    </span>
  );
}

function Viewer({ item, onClose }: { item: StatusItem; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title={`Posted ${relativeTime(item.postedAt)}`}>
      {item.hasFile && item.type === 'image' ? (
        <img
          src={file(item.id)}
          alt="Status picture"
          className="max-h-[60vh] w-full object-contain"
        />
      ) : null}
      {item.hasFile && item.type === 'video' ? (
        <VideoPlayer
          src={file(item.id)}
          poster={thumb(item.id)}
          preload="none"
          className="max-h-[60vh] w-full rounded-md"
        />
      ) : null}
      {item.hasFile && item.type === 'audio' ? (
        <audio src={file(item.id)} controls className="w-full" />
      ) : null}
      {!item.hasFile && item.type !== 'text' ? (
        <p className="text-sm text-muted">
          The {item.type} file was not kept. {item.failure}
        </p>
      ) : null}
      {item.text ? (
        <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink">{item.text}</p>
      ) : null}
      <p className="mt-3 text-xs text-muted">Expires {relativeTime(item.expiresAt)}</p>
      {item.hasFile ? (
        <a href={file(item.id)} download className="inline-flex min-h-11 items-center text-sm">
          Download
        </a>
      ) : null}
    </Dialog>
  );
}

export function StatusesPage() {
  const { prefix } = runtimeConfig();
  const live = useLiveConnected();
  const [sessionId, setSessionId] = useState('');
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  // The open person, type and status live in the address, so the back button steps out.
  const [params, setParams] = useSearchParams();
  const statuses = useQuery({
    queryKey: ['statuses', sessionId],
    queryFn: () => api.get<StatusList>(`/statuses${sessionId ? `?sessionId=${sessionId}` : ''}`),
    refetchInterval: live ? false : 30_000,
  });
  const person = params.get('person');
  const kind = params.get('kind') ?? 'all';
  const planning = params.get('view') === 'schedule';
  const group = statuses.data?.groups.find((g) => g.senderJid === person);
  const item = group?.items.find((i) => i.id === params.get('status'));
  const shown = group?.items.filter((i) => kind === 'all' || i.type === kind) ?? [];
  const at = (extra: Record<string, string>) => ({ person: person ?? '', kind, ...extra });

  return (
    <>
      <PageHeader
        title="Statuses"
        helper="See the statuses your contacts post, and schedule your own."
      />
      <div className="space-y-5">
        <div role="group" aria-label="Statuses view" className="seg flex gap-1">
          {(
            [
              ['seen', 'From contacts'],
              ['schedule', 'My schedule'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={planning === (id === 'schedule')}
              onClick={() => setParams(id === 'schedule' ? { view: 'schedule' } : {})}
              className="min-h-11 flex-1 rounded-full text-sm font-bold text-muted"
            >
              {label}
            </button>
          ))}
        </div>
        {planning ? (
          <StatusScheduler sessions={sessions.data?.items ?? []} />
        ) : (
          <>
            <CaptureStrip path="/statuses/diagnostics" noun="status" />
            {statuses.data && !statuses.data.storageReady ? (
              <Banner tone="info" title="Files are not being kept">
                Add a bucket under <Link to={`${prefix}/settings`}>Settings, Storage</Link> to keep
                status pictures and videos.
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
                  ...(sessions.data?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            ) : null}
            {statuses.isPending ? (
              <CardSkeleton rows={4} />
            ) : statuses.isError ? (
              <ErrorBlock error={statuses.error} onRetry={() => void statuses.refetch()} />
            ) : !group ? (
              statuses.data.groups.length === 0 ? (
                <p className="rounded-lg border border-line bg-surface p-6 text-center text-sm text-muted shadow-card">
                  No statuses yet. When a contact posts one, it appears here.
                </p>
              ) : (
                <ul className="space-y-3">
                  {statuses.data.groups.map((g) => (
                    <li key={g.senderJid}>
                      <button
                        type="button"
                        onClick={() => setParams({ person: g.senderJid })}
                        className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left shadow-card"
                      >
                        <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border-2 border-brand">
                          {g.items[0] ? <Preview item={g.items[0]} /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold text-ink">
                            {nameOf(g.senderName, g.senderJid)}
                          </span>
                          <span className="block text-sm text-muted">
                            {g.items.length} {g.items.length === 1 ? 'status' : 'statuses'} ·{' '}
                            {relativeTime(g.latestAt)}
                          </span>
                        </span>
                        <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <section className="space-y-4">
                <button
                  type="button"
                  onClick={() => setParams({})}
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-link"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  All people
                </button>
                <h2 className="font-display text-xl font-extrabold text-ink">
                  {nameOf(group.senderName, group.senderJid)}
                </h2>
                <div
                  role="group"
                  aria-label="Status type"
                  className="seg flex gap-1 overflow-x-auto"
                >
                  {KINDS.map(([id, label]) => {
                    const total = group.items.filter((i) => id === 'all' || i.type === id).length;
                    return total ? (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={kind === id}
                        onClick={() => setParams({ person: group.senderJid, kind: id })}
                        className="min-h-11 flex-1 whitespace-nowrap rounded-full px-3 text-sm font-bold text-muted"
                      >
                        {label} {total}
                      </button>
                    ) : null;
                  })}
                </div>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {shown.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        aria-label={`${entry.type} status, ${relativeTime(entry.postedAt)}`}
                        onClick={() => setParams(at({ status: entry.id }))}
                        className="relative block aspect-[3/4] w-full overflow-hidden rounded-2xl border-2 border-white shadow-card"
                      >
                        <Preview item={entry} />
                      </button>
                    </li>
                  ))}
                </ul>
                {item ? <Viewer item={item} onClose={() => setParams(at({}))} /> : null}
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
