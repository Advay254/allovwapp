import { useQuery } from '@tanstack/react-query';
import type { SessionEventList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Card } from '../components/card';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import {
  absoluteTime,
  closeCodeLabel,
  formatUptime,
  relativeTime,
  sessionStatusInfo,
} from '../lib/format';

export function SessionHistory({ sessionId }: { sessionId: string }) {
  const events = useQuery({
    queryKey: ['gw-events', sessionId],
    queryFn: () => api.get<SessionEventList>(`/sessions/${sessionId}/events?limit=30`),
    refetchInterval: 10_000,
  });
  return (
    <Card
      title="Connection history"
      description="Every status change, with the reason WhatsApp gave."
    >
      {events.isPending ? (
        <CardSkeleton rows={4} />
      ) : events.isError ? (
        <ErrorBlock error={events.error} onRetry={() => void events.refetch()} />
      ) : (
        <div className="space-y-4">
          {events.data.pattern ? (
            <Banner tone="info" title="The drops follow a pattern">
              {events.data.pattern}
            </Banner>
          ) : null}
          {events.data.items.length === 0 ? (
            <p className="text-sm text-muted">Nothing has happened yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {events.data.items.map((event) => {
                const reason = event.reason ?? closeCodeLabel(event.closeCode);
                return (
                  <li key={event.id} className="py-3">
                    <p className="text-sm font-medium text-ink">
                      {sessionStatusInfo(event.toStatus).label}
                      {event.fromStatus ? (
                        <span className="font-normal text-muted">
                          {' '}
                          from {sessionStatusInfo(event.fromStatus).label}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted">
                      <time dateTime={event.at} title={absoluteTime(event.at)}>
                        {relativeTime(event.at)}
                      </time>
                      {event.closeCode !== null ? ` · code ${event.closeCode}` : ''}
                      {event.socketUptimeSeconds !== null
                        ? ` · was up ${formatUptime(event.socketUptimeSeconds)}`
                        : ''}
                    </p>
                    {reason ? <p className="mt-0.5 text-sm text-muted">{reason}</p> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}
