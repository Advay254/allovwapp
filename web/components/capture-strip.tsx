import { useQuery } from '@tanstack/react-query';
import type { CaptureDiagnostics } from '@allov/shared';
import { api } from '../lib/api';
import { absoluteTime } from '../lib/format';
import { useLiveConnected } from '../lib/live';

/**
 * A short status line above Statuses and View once: whether receiving is active, when the last
 * item arrived, and in plain words why the list may be empty.
 */
export function CaptureStrip({ path, noun }: { path: string; noun: string }) {
  const live = useLiveConnected();
  const query = useQuery({
    queryKey: ['capture-diagnostics', path],
    queryFn: () => api.get<CaptureDiagnostics>(path),
    refetchInterval: live ? 60_000 : 20_000,
  });
  const d = query.data;
  if (!d) return null;
  return (
    <section
      aria-label={`Status of ${noun}`}
      className="rounded-lg border border-line bg-surface p-4 text-sm shadow-card"
    >
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-2 font-medium text-ink">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 rounded-full ${d.receiving ? 'bg-ok' : 'bg-warn'}`}
          />
          {d.receiving ? 'Receiving' : 'Not receiving'}
        </span>
        <span className="text-muted">
          {d.connectedSessions} of {d.totalSessions} session{d.totalSessions === 1 ? '' : 's'}{' '}
          connected
        </span>
        <span className="text-muted">
          {d.lastAt ? `Last ${noun}: ${absoluteTime(d.lastAt)}` : `No ${noun} received yet`}
        </span>
      </p>
      {d.reasons.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          {d.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
