import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { FlowsOverview } from '@allov/shared';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { absoluteTime, relativeTime } from '../lib/format';
import { Card, Stat } from './card';
import { ErrorBlock } from './error-block';
import { CardSkeleton } from './skeleton';

/** Flows at a glance: how many are live, how they ran in 24 hours and the newest failure. */
export function FlowsOverviewCard() {
  const { prefix } = runtimeConfig();
  const data = useQuery({
    queryKey: ['flows-overview'],
    queryFn: () => api.get<FlowsOverview>('/flows/overview'),
    refetchInterval: 30_000,
  });
  return (
    <Card title="Flows" description="Automations that reply, route and send for you.">
      {data.isPending ? (
        <CardSkeleton />
      ) : data.isError ? (
        <ErrorBlock error={data.error} onRetry={() => void data.refetch()} />
      ) : (
        <div className="space-y-4">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Stat label="Live flows">
              <span className="tabular-nums">{data.data.live}</span>
            </Stat>
            <Stat label="Runs, last 24 hours">
              <span className="tabular-nums">{data.data.runs24h}</span>
            </Stat>
            <Stat label="Failed, last 24 hours">
              <span className="tabular-nums">{data.data.failed24h}</span>
            </Stat>
          </dl>
          {data.data.lastFailure ? (
            <p className="text-sm text-ink">
              Last failure:{' '}
              <Link to={`${prefix}/flows/${data.data.lastFailure.flowId}`} className="text-link">
                {data.data.lastFailure.flowName}
              </Link>{' '}
              <time
                dateTime={data.data.lastFailure.at}
                title={absoluteTime(data.data.lastFailure.at)}
                className="text-muted"
              >
                {relativeTime(data.data.lastFailure.at)}
              </time>
              {data.data.lastFailure.message ? (
                <span className="block break-words text-muted">
                  {data.data.lastFailure.message}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="text-sm text-muted">No flow has failed yet.</p>
          )}
        </div>
      )}
    </Card>
  );
}
