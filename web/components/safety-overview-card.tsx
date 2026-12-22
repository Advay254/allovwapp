import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from './card';
import { StatusPill } from './status-pill';
import { api } from '../lib/api';
import { runtimeConfig } from '../lib/config';

interface Item {
  id: string;
  name: string;
  sentToday: number;
  dailyCap: number;
  slowedDown: boolean;
  paused: boolean;
  warmupDay: number | null;
  warmupDays: number | null;
}

/** One line per linked number: how much it sent in 24 hours against its cap, and any safety state. */
export function SafetyOverviewCard() {
  const { prefix } = runtimeConfig();
  const safety = useQuery({
    queryKey: ['gw-safety-overview'],
    queryFn: () => api.get<{ items: Item[] }>('/safety/overview'),
    refetchInterval: 20000,
  });
  const items = safety.data?.items ?? [];
  return (
    <Card title="Number safety" description="Sends in the last 24 hours against each number's cap.">
      {items.length === 0 ? (
        <p className="text-sm text-muted">No linked numbers yet.</p>
      ) : (
        <ul className="space-y-3" aria-label="Number safety per session">
          {items.map((s) => {
            const pct = Math.min(100, Math.round((s.sentToday / Math.max(1, s.dailyCap)) * 100));
            return (
              <li key={s.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    className="inline-flex min-h-11 min-w-11 items-center font-semibold text-link underline"
                    to={`${prefix}/sessions/${s.id}`}
                  >
                    {s.name}
                  </Link>
                  <span className="flex flex-wrap gap-2">
                    {s.paused ? <StatusPill tone="bad">Paused</StatusPill> : null}
                    {s.slowedDown && !s.paused ? (
                      <StatusPill tone="warn">Slowed down</StatusPill>
                    ) : null}
                    {s.warmupDay ? (
                      <StatusPill tone="neutral">
                        Warm-up day {s.warmupDay} of {s.warmupDays}
                      </StatusPill>
                    ) : null}
                  </span>
                </div>
                <div
                  className="mt-1 h-2 overflow-hidden rounded bg-line"
                  role="progressbar"
                  aria-valuenow={s.sentToday}
                  aria-valuemin={0}
                  aria-valuemax={s.dailyCap}
                  aria-label={`${s.name}: ${s.sentToday} of ${s.dailyCap} sent today`}
                >
                  <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-sm text-muted">
                  {s.sentToday} of {s.dailyCap} sent
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
