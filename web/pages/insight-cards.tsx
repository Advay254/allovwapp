import { useQuery } from '@tanstack/react-query';
import { Card } from '../components/card';
import { api } from '../lib/api';
import { formatUptime } from '../lib/format';

interface Insights {
  storage: { label: string; bytes: number; files: number }[];
  health: {
    id: string;
    name: string;
    drops: number;
    lastReason: string | null;
    lastCode: number | null;
    periodicSeconds: number | null;
  }[];
}

const COLOURS = ['#2563eb', '#16a34a', '#9333ea'];
const size = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : bytes >= 1e6
      ? `${(bytes / 1e6).toFixed(1)} MB`
      : `${Math.ceil(bytes / 1000)} KB`;

export function InsightCards() {
  const query = useQuery({
    queryKey: ['insights'],
    queryFn: () => api.get<Insights>('/insights'),
    refetchInterval: 60_000,
  });
  const storage = [...(query.data?.storage ?? [])].sort((a, b) => a.bytes - b.bytes);
  const total = storage.reduce((n, s) => n + s.bytes, 0);
  let start = 0;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Storage" description="Files kept in your bucket, by recorded size.">
        <div className="flex flex-wrap items-center gap-6">
          <div className="relative h-36 w-36">
            <svg viewBox="0 0 42 42" className="h-36 w-36 -rotate-90" aria-hidden="true">
              <circle cx="21" cy="21" r="15.9155" fill="none" strokeWidth="6" stroke="#e5e7eb" />
              {storage.map((s, i) => {
                const share = total ? (s.bytes / total) * 100 : 0;
                const offset = -start;
                start += share;
                return (
                  <circle
                    key={s.label}
                    cx="21"
                    cy="21"
                    r="15.9155"
                    fill="none"
                    strokeWidth="6"
                    stroke={COLOURS[i]}
                    strokeDasharray={`${share} ${100 - share}`}
                    strokeDashoffset={offset}
                  />
                );
              })}
            </svg>
            <p className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-ink">
              {total ? size(total) : 'Empty'}
            </p>
          </div>
          <ul className="space-y-2 text-sm">
            {storage.map((s, i) => (
              <li key={s.label} className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-sm" style={{ background: COLOURS[i] }} />
                <span className="text-ink">{s.label}</span>
                <span className="text-muted">
                  {s.bytes ? size(s.bytes) : '0 KB'}, {s.files} {s.files === 1 ? 'file' : 'files'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Card>
      <Card title="Connection health" description="Drops recorded in the last 24 hours.">
        {query.data?.health?.length ? (
          <ul className="divide-y divide-line">
            {query.data.health.map((h) => (
              <li key={h.id} className="py-2 text-sm [overflow-wrap:anywhere]">
                <p className="font-medium text-ink">
                  {h.name}: {h.drops} {h.drops === 1 ? 'drop' : 'drops'}
                </p>
                {h.drops ? (
                  <p className="text-muted">
                    Latest: {h.lastReason ?? 'no reason given'}
                    {h.lastCode ? ` (code ${h.lastCode})` : ''}
                  </p>
                ) : null}
                {h.periodicSeconds !== null ? (
                  <p className="text-ink">
                    The drop looks periodic. It was connected for {formatUptime(h.periodicSeconds)}.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{query.isPending ? 'Loading.' : 'No sessions yet.'}</p>
        )}
      </Card>
    </div>
  );
}
