import { useQuery } from '@tanstack/react-query';
import { Clock, Inbox, Send, Smartphone, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Overview, StatusDto } from '@allov/shared';
import { ErrorBlock } from '../components/error-block';
import { Flow, Facets } from './home-art';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { actionLabel, formatUptime, relativeTime, sessionStatusInfo } from '../lib/format';
import { useLiveConnected } from '../lib/live';

const HOURS = 24;
const panel = 'min-w-0 rounded-lg border border-line bg-surface p-4 shadow-card';
const heading = 'mb-3 text-base font-bold';

function SystemLine() {
  const status = useQuery({
    queryKey: ['status'],
    queryFn: () => api.get<StatusDto>('/system/status'),
    refetchInterval: 30_000,
  });
  return (
    <footer className="mt-8 text-sm">
      <h2 className="font-bold">System status</h2>
      {status.data ? (
        <>
          <p className="text-muted">
            Version {status.data.version}. Running for {formatUptime(status.data.uptimeSeconds)}.
            Database {status.data.database.status}.
          </p>
          {status.data.warnings.map((warning) => (
            <p key={warning} className="text-warn">
              {warning}
            </p>
          ))}
        </>
      ) : status.isError ? (
        <ErrorBlock error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <p className="text-muted">Checking.</p>
      )}
    </footer>
  );
}

function Home() {
  const { prefix } = runtimeConfig();
  const live = useLiveConnected();
  const overview = useQuery({
    queryKey: ['overview', HOURS],
    queryFn: () => api.get<Overview>(`/overview?hours=${HOURS}`),
    refetchInterval: live ? false : 30_000,
  });
  if (overview.isPending) return <p role="status">Loading your lines.</p>;
  if (overview.isError)
    return <ErrorBlock error={overview.error} onRetry={() => void overview.refetch()} />;
  const { totals, delivery, sessions, checklist, activity } = overview.data;
  const up = sessions.filter((s) => s.status === 'connected').length;
  const todo = [
    { done: checklist.sessionCreated, label: 'Create a session', to: 'sessions' },
    { done: checklist.sessionLinked, label: 'Link a phone number', to: 'sessions' },
    { done: checklist.apiKeyCreated, label: 'Create an API key', to: 'api-keys' },
    { done: checklist.webhookCreated, label: 'Add a webhook', to: 'webhooks' },
  ].find((step) => !step.done);
  const figures = [
    ['Sent', totals.sent, Send],
    ['Received', totals.received, Inbox],
    ['Failed', totals.failed, TriangleAlert],
    ['Waiting', delivery.queued, Clock],
  ] as const;
  const stages = [
    ['Read', delivery.read, '#1d4ed8'],
    ['Delivered', delivery.delivered, '#60a5fa'],
    ['Sent', delivery.sent, '#a5b4fc'],
    ['Failed', delivery.failed, '#dc2626'],
  ] as const;
  const total = stages.reduce((sum, [, n]) => sum + n, 0);
  let offset = 0;
  return (
    <div className="space-y-4">
      <section className="hero relative isolate overflow-hidden rounded-lg bg-gradient-to-r from-[#10276f] via-deep to-blue-600 px-5 py-5 text-white shadow-pop">
        <Facets />
        <div className="relative">
          <h1 className="max-w-[14rem] text-xl font-extrabold sm:max-w-none sm:text-2xl">
            {sessions.length === 0
              ? 'Link your first number'
              : `${up} of ${sessions.length} lines connected`}
          </h1>
          <ul aria-hidden="true" className="mt-2 flex gap-1.5">
            {sessions.map((line) => (
              <li
                key={line.id}
                className={`h-1.5 w-8 rounded-full ${line.status === 'connected' ? 'bg-brand' : 'bg-white/30'}`}
              />
            ))}
          </ul>
          {todo ? (
            <Link
              to={`${prefix}/${todo.to}`}
              className="mt-4 inline-flex min-h-9 items-center rounded-full bg-surface px-4 text-xs font-bold text-deep no-underline shadow-md"
            >
              {todo.label}
            </Link>
          ) : null}
        </div>
      </section>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map(([label, n, Icon]) => (
          <div key={label} className={`${panel} flex items-center gap-3`}>
            <Icon
              className="h-10 w-10 shrink-0 rounded-md bg-gradient-to-br from-blue-500 to-deep p-2.5 text-white shadow-lg shadow-blue-900/25"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <dd className="text-xl font-extrabold tabular-nums">{n}</dd>
              <dt className="truncate text-xs text-muted">{label}</dt>
            </div>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${panel} chart-card lg:col-span-2`}>
          <h2 className={heading}>Last 24 hours</h2>
          <Flow series={overview.data.series} />
          <p className="mt-2 flex gap-4 text-sm">
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-link" />
              Sent
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-sky-300" />
              Received
            </span>
          </p>
        </section>
        <section className={`${panel} chart-card`}>
          <h2 className={heading}>Delivery</h2>
          <svg viewBox="0 0 42 42" aria-hidden="true" className="mx-auto h-36 w-36 -rotate-90">
            <circle cx="21" cy="21" r="15.9" fill="none" stroke="#e1e8f5" strokeWidth="5" />
            {stages.map(([label, n, color]) => {
              const share = total ? (n / total) * 100 : 0;
              const start = offset;
              offset += share;
              return (
                <circle
                  key={label}
                  cx="21"
                  cy="21"
                  r="15.9"
                  fill="none"
                  stroke={color}
                  strokeWidth="5"
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={-start}
                />
              );
            })}
          </svg>
          <ul className="mt-3 space-y-1 text-sm">
            {stages.map(([label, n, color]) => (
              <li key={label} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                {label}
                <b className="ml-auto">{n}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          <h2 className={heading}>Your lines</h2>
          <ul className="space-y-3">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link
                  to={`${prefix}/sessions/${s.id}`}
                  className={`${panel} flex items-center gap-3 text-ink no-underline`}
                >
                  <Smartphone
                    className="h-10 w-10 shrink-0 rounded-full bg-soft-info p-2 text-link"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate">{s.name}</b>
                    <span className="text-sm text-muted">
                      {s.uptimePercent === null ? 'No history yet' : `${s.uptimePercent}% online`}
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${s.status === 'connected' ? 'bg-soft-ok text-ok' : 'bg-soft-danger text-danger'}`}
                  >
                    {sessionStatusInfo(s.status).label}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className={heading}>Recent activity</h2>
          <ol className="space-y-3 border-l-2 border-line pl-4">
            {activity.slice(0, 5).map((item) => (
              <li key={item.id} className={panel}>
                <time dateTime={item.createdAt} className="float-right text-xs text-muted">
                  {relativeTime(item.createdAt)}
                </time>
                <b className="block text-sm">{actionLabel(item.action)}</b>
                <span className="text-sm text-muted">{item.actor}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

export function OverviewPage() {
  return (
    <>
      <Home />
      <SystemLine />
    </>
  );
}
