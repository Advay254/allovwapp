import { useQuery } from '@tanstack/react-query';
import { Check, Circle, History } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Overview, StatusDto } from '@allov/shared';
import { Card, Stat } from '../components/card';
import { ErrorBlock } from '../components/error-block';
import { PageHeader } from '../components/page-header';
import { CardSkeleton } from '../components/skeleton';
import { Banner } from '../components/banner';
import { StatusPill } from '../components/status-pill';
import { api } from '../lib/api';
import { SafetyOverviewCard } from '../components/safety-overview-card';
import { FlowsOverviewCard } from '../components/flows-overview-card';
import { CountUp } from '../components/count-up';
import { TrafficChart, fillHours } from '../components/traffic-chart';
import { DashboardCards } from './dashboard-cards';
import { InsightCards } from './insight-cards';
import { runtimeConfig } from '../lib/config';
import { absoluteTime, actionLabel, formatUptime, relativeTime } from '../lib/format';
import { useLiveConnected } from '../lib/live';

function StatusCard() {
  const status = useQuery({
    queryKey: ['status'],
    queryFn: () => api.get<StatusDto>('/system/status'),
    refetchInterval: 30_000,
  });
  return (
    <Card title="System status" description="Live information from the running service.">
      {status.isPending ? (
        <CardSkeleton />
      ) : status.isError ? (
        <ErrorBlock error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <div className="space-y-4">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Stat label="Service version">
              <span className="font-mono text-sm">{status.data.version}</span>
            </Stat>
            <Stat label="Uptime">{formatUptime(status.data.uptimeSeconds)}</Stat>
            <Stat label="Database">
              {status.data.database.status === 'ready' ? (
                <StatusPill tone="ok">Ready</StatusPill>
              ) : status.data.database.status === 'connecting' ? (
                <StatusPill tone="warn">Connecting</StatusPill>
              ) : (
                <StatusPill tone="bad">Error</StatusPill>
              )}
              {status.data.database.lastCheckAt ? (
                <span className="mt-0.5 block text-sm font-normal text-muted">
                  Last check{' '}
                  <time
                    dateTime={status.data.database.lastCheckAt}
                    title={absoluteTime(status.data.database.lastCheckAt)}
                  >
                    {relativeTime(status.data.database.lastCheckAt)}
                  </time>
                </span>
              ) : null}
            </Stat>
          </dl>
          {status.data.warnings.length > 0 ? (
            <Banner tone="warning" title="Configuration warnings">
              <ul className="list-disc space-y-1 pl-5">
                {status.data.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Banner>
          ) : null}
        </div>
      )}
    </Card>
  );
}

const HOURS = 24;

function Checklist({ data }: { data: Overview['checklist'] }) {
  const { prefix } = runtimeConfig();
  const steps = [
    { done: data.sessionCreated, label: 'Create a session', to: `${prefix}/sessions` },
    { done: data.sessionLinked, label: 'Link a phone number', to: `${prefix}/sessions` },
    { done: data.apiKeyCreated, label: 'Create an API key', to: `${prefix}/api-keys` },
    { done: data.webhookCreated, label: 'Add a webhook', to: `${prefix}/webhooks` },
    { done: data.messageSent, label: 'Send your first message', to: `${prefix}/docs` },
  ];
  if (steps.every((step) => step.done)) return null;
  return (
    <Card title="Get started" description="Five steps to a working integration.">
      <ol className="space-y-1">
        {steps.map((step) => (
          <li key={step.label} className="flex min-h-11 items-center gap-3 text-sm">
            {step.done ? (
              <Check className="h-5 w-5 text-ok" aria-hidden="true" />
            ) : (
              <Circle className="h-5 w-5 text-muted" aria-hidden="true" />
            )}
            {step.done ? (
              <span className="text-muted line-through">{step.label}</span>
            ) : step.label === 'Send your first message' ? (
              <a href="/docs" className="inline-flex min-h-11 items-center">
                {step.label}
              </a>
            ) : (
              <Link to={step.to} className="inline-flex min-h-11 items-center">
                {step.label}
              </Link>
            )}
            <span className="sr-only">{step.done ? 'Done' : 'Not done yet'}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function TrafficCards() {
  const live = useLiveConnected();
  const overview = useQuery({
    queryKey: ['overview', HOURS],
    queryFn: () => api.get<Overview>(`/overview?hours=${HOURS}`),
    refetchInterval: live ? false : 30_000,
  });
  if (overview.isPending) return <CardSkeleton rows={4} />;
  if (overview.isError)
    return <ErrorBlock error={overview.error} onRetry={() => void overview.refetch()} />;
  const data = overview.data;
  const rate =
    data.totals.webhooksOk + data.totals.webhooksFailed === 0
      ? null
      : Math.round(
          (data.totals.webhooksOk / (data.totals.webhooksOk + data.totals.webhooksFailed)) * 100,
        );
  return (
    <>
      <Checklist data={data.checklist} />
      <Card title="Last 24 hours" description="Counted by the hour.">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Sent">
            <CountUp value={data.totals.sent} />
          </Stat>
          <Stat label="Received">
            <CountUp value={data.totals.received} />
          </Stat>
          <Stat label="Failed">
            <CountUp value={data.totals.failed} />
          </Stat>
          <Stat label="Webhooks delivered">{rate === null ? 'None yet' : `${rate}%`}</Stat>
        </dl>
        <div className="mt-5">
          <TrafficChart points={fillHours(data.series, HOURS)} />
        </div>
      </Card>
      <Card title="Delivery" description="Where messages sent in this period stand.">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat label="Waiting to send">{data.delivery.queued}</Stat>
          <Stat label="Sent">{data.delivery.sent}</Stat>
          <Stat label="Delivered">{data.delivery.delivered}</Stat>
          <Stat label="Read">{data.delivery.read}</Stat>
          <Stat label="Failed">{data.delivery.failed}</Stat>
        </dl>
      </Card>
      <Card title="Sessions" description="Connected time over the last 24 hours.">
        {data.sessions.length === 0 ? (
          <p className="text-sm text-muted">No sessions yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <span className="font-medium text-ink">{session.name}</span>
                <span className="text-muted">
                  {session.status.replace('_', ' ')}
                  {session.uptimePercent === null ? '' : ` · ${session.uptimePercent}% online`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data.topChats.length > 0 ? (
        <Card title="Busiest chats">
          <ol className="divide-y divide-line">
            {data.topChats.map((chat) => (
              <li
                key={`${chat.sessionId}${chat.chatId}`}
                className="flex justify-between gap-3 py-3 text-sm"
              >
                <span className="min-w-0 truncate text-ink">
                  {chat.name ?? chat.chatId.split('@')[0]}
                </span>
                <span className="shrink-0 tabular-nums text-muted">
                  {chat.messageCount} messages
                </span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      <Card title="Recent activity" description="Sign ins, sends, and changes to settings.">
        {data.activity.length === 0 ? (
          <p className="text-sm text-muted">No activity has been recorded yet.</p>
        ) : (
          <ol className="divide-y divide-line">
            {data.activity.map((item) => (
              <li key={item.id} className="flex items-start gap-3 py-3">
                <History className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{actionLabel(item.action)}</p>
                  {item.actor ? (
                    <p className="truncate text-sm text-muted">
                      by <span className="font-mono text-xs">{item.actor}</span>
                    </p>
                  ) : null}
                </div>
                <time
                  dateTime={item.createdAt}
                  title={absoluteTime(item.createdAt)}
                  className="shrink-0 text-sm text-muted"
                >
                  {relativeTime(item.createdAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </>
  );
}

export function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        helper="How your sessions, messages and webhooks are doing right now."
      />
      <div className="space-y-6">
        <DashboardCards />
        <TrafficCards />
        <InsightCards />
        <SafetyOverviewCard />
        <FlowsOverviewCard />
        <StatusCard />
      </div>
    </>
  );
}
