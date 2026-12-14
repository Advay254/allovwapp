import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileJson, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { type DeliveryDetail, type DeliveryList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { EVENT_LABELS, absoluteTime, relativeTime } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';

const DELIVERY_TONE = { delivered: 'ok', pending: 'warn', failed: 'bad' } as const;
const DELIVERY_LABEL = { delivered: 'Delivered', pending: 'Waiting', failed: 'Gave up' } as const;

export function DeliveriesCard() {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [status, setStatus] = useState('');
  const deliveries = useQuery({
    queryKey: ['gw-deliveries', status],
    queryFn: () =>
      api.get<DeliveryList>(`/webhooks/deliveries?limit=30${status ? `&status=${status}` : ''}`),
    refetchInterval: 8000,
  });
  const [viewing, setViewing] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ['gw-delivery', viewing],
    queryFn: () => api.get<DeliveryDetail>(`/webhooks/deliveries/${viewing ?? ''}`),
    enabled: viewing !== null,
  });
  const replay = useMutation({
    mutationFn: (id: string) => api.post(`/webhooks/deliveries/${id}/replay`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-deliveries'] }),
  });
  return (
    <Card title="Recent deliveries" description="Failed events can be sent again by hand.">
      <SelectField
        label="Show"
        info="Filters the list by what happened to each delivery."
        value={status}
        className="mb-4 max-w-xs"
        onChange={(event) => setStatus(event.target.value)}
        options={[
          { value: '', label: 'All' },
          { value: 'pending', label: 'Waiting' },
          { value: 'delivered', label: 'Delivered' },
          { value: 'failed', label: 'Gave up' },
        ]}
      />
      {deliveries.isPending ? (
        <CardSkeleton rows={3} />
      ) : deliveries.isError ? (
        <ErrorBlock error={deliveries.error} onRetry={() => void deliveries.refetch()} />
      ) : deliveries.data.items.length === 0 ? (
        <p className="text-sm text-muted">No deliveries to show.</p>
      ) : (
        <ul className="divide-y divide-line">
          {deliveries.data.items.map((delivery) => (
            <li key={delivery.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">
                  {EVENT_LABELS[delivery.eventType] ?? delivery.eventType}
                </p>
                <StatusPill tone={DELIVERY_TONE[delivery.status]}>
                  {DELIVERY_LABEL[delivery.status]}
                </StatusPill>
              </div>
              <p className="text-sm text-muted">
                {delivery.attempts} {delivery.attempts === 1 ? 'attempt' : 'attempts'}
                {delivery.lastStatusCode ? ` · status ${delivery.lastStatusCode}` : ''}
                {' · '}
                <time dateTime={delivery.createdAt} title={absoluteTime(delivery.createdAt)}>
                  {relativeTime(delivery.createdAt)}
                </time>
              </p>
              {delivery.lastError && delivery.status !== 'delivered' ? (
                <p className="text-sm text-muted">{delivery.lastError}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-3">
                <Button variant="secondary" icon={FileJson} onClick={() => setViewing(delivery.id)}>
                  View payload
                </Button>
              </div>
              {canWrite && delivery.status !== 'pending' ? (
                <div className="mt-2">
                  <Button
                    variant="secondary"
                    icon={RotateCw}
                    loading={replay.isPending && replay.variables === delivery.id}
                    onClick={() => replay.mutate(delivery.id)}
                  >
                    Send again
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {replay.error instanceof ApiError ? (
        <div className="mt-3">
          <Banner tone="warning" title={replay.error.message} />
        </div>
      ) : null}
      <Dialog open={viewing !== null} onClose={() => setViewing(null)} title="Event payload">
        {detail.isPending ? (
          <CardSkeleton rows={3} />
        ) : detail.isError ? (
          <ErrorBlock error={detail.error} onRetry={() => void detail.refetch()} />
        ) : detail.data.payload ? (
          <pre className="max-h-96 overflow-auto rounded-md bg-canvas p-3 font-mono text-xs text-ink">
            {JSON.stringify(detail.data.payload, null, 2)}
          </pre>
        ) : (
          <p className="text-sm text-muted">
            The payload was cleared after the event was delivered. You can keep payloads in
            Settings, Data.
          </p>
        )}
      </Dialog>
    </Card>
  );
}
