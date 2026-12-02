import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useState } from 'react';
import type { AuditPage } from '@allov/shared';
import { Button } from '../components/button';
import { ErrorBlock } from '../components/error-block';
import { PageHeader } from '../components/page-header';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { absoluteTime, actionLabel, relativeTime } from '../lib/format';
import { useSession } from '../lib/session';

const PAGE_SIZE = 25;

export function AuditPage() {
  const session = useSession();
  const workspaceId = session.data?.workspaces[0]?.id;
  const [page, setPage] = useState(1);
  const audit = useQuery({
    queryKey: ['audit', workspaceId, page],
    enabled: Boolean(workspaceId),
    queryFn: () =>
      api.get<AuditPage>(`/workspaces/${workspaceId}/audit?page=${page}&pageSize=${PAGE_SIZE}`),
  });
  const pages = audit.data ? Math.max(1, Math.ceil(audit.data.total / PAGE_SIZE)) : 1;
  return (
    <>
      <PageHeader
        title="Activity"
        helper="Who did what, newest first. Passwords, keys and secrets are never written here."
      />
      {audit.isPending ? (
        <CardSkeleton rows={6} />
      ) : audit.isError ? (
        <ErrorBlock error={audit.error} onRetry={() => void audit.refetch()} />
      ) : audit.data.items.length === 0 ? (
        <p className="text-sm text-muted">Nothing has been recorded yet.</p>
      ) : (
        <>
          <ol className="divide-y divide-line rounded-lg border border-line bg-surface px-4 shadow-card">
            {audit.data.items.map((item) => (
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
          <div className="mt-4 flex items-center justify-between gap-3">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Newer
            </Button>
            <span className="text-sm text-muted">
              Page {page} of {pages}
            </span>
            <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Older
            </Button>
          </div>
        </>
      )}
    </>
  );
}
