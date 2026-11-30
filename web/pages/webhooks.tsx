import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  WEBHOOK_EVENT_TYPES,
  type DeliveryList,
  type WebhookEndpointCreated,
  type WebhookEndpointDto,
  type WebhookEndpointList,
} from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SecretReveal } from '../components/secret-reveal';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { EVENT_LABELS, absoluteTime, relativeTime } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';

function AddEndpointDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>([...WEBHOOK_EVENT_TYPES]);
  const create = useMutation({
    mutationFn: () => api.post<WebhookEndpointCreated>('/webhooks', { url: url.trim(), events }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-webhooks'] }),
  });
  const close = () => {
    setUrl('');
    setEvents([...WEBHOOK_EVENT_TYPES]);
    create.reset();
    onClose();
  };
  const invalid = url.trim().length < 8 || events.length === 0;
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) create.mutate();
  };
  return (
    <Dialog open={open} onClose={close} title={create.data ? 'Signing secret' : 'Add a webhook'}>
      {create.data ? (
        <div className="space-y-4">
          <SecretReveal label="signing secret" secret={create.data.secret} />
          <p className="text-sm text-muted">
            Every request carries an <span className="font-mono">X-Allov-Signature</span> header. Check it with this secret before you trust the request.
          </p>
          <div className="flex justify-end"><Button onClick={close}>I have copied it</Button></div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <TextField label="Endpoint address" name="webhookUrl" type="url" value={url} autoFocus
            placeholder="https://example.com/hooks/allov"
            helper="A public address. Private and internal addresses are refused." onChange={(event) => setUrl(event.target.value)} />
          <fieldset>
            <legend className="text-sm font-medium text-ink">Events to send</legend>
            <div className="mt-2 space-y-1">
              {WEBHOOK_EVENT_TYPES.map((type) => (
                <label key={type} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input type="checkbox" className="h-5 w-5" checked={events.includes(type)}
                    onChange={(event) => setEvents(event.target.checked ? [...events, type] : events.filter((e) => e !== type))} />
                  <span>{EVENT_LABELS[type]} <span className="font-mono text-xs text-muted">{type}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div aria-live="polite">{create.error instanceof ApiError ? <Banner tone="danger" title={create.error.message} /> : null}</div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button type="submit" loading={create.isPending} disabled={invalid}>Add webhook</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function EndpointsCard() {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<WebhookEndpointDto | null>(null);
  const endpoints = useQuery({ queryKey: ['gw-webhooks'], queryFn: () => api.get<WebhookEndpointList>('/webhooks') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['gw-webhooks'] });
  const toggle = useMutation({
    mutationFn: (endpoint: WebhookEndpointDto) => api.patch<WebhookEndpointDto>(`/webhooks/${endpoint.id}`, { active: !endpoint.active }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/webhooks/${id}`),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
  });
  return (
    <Card title="Endpoints" description="Where events are sent. Each event is stored first, then delivered, and retried up to 8 times.">
      {canWrite ? <div className="mb-4"><Button icon={Plus} onClick={() => setAdding(true)}>Add webhook</Button></div> : null}
      {endpoints.isPending ? (
        <CardSkeleton rows={3} />
      ) : endpoints.isError ? (
        <ErrorBlock error={endpoints.error} onRetry={() => void endpoints.refetch()} />
      ) : endpoints.data.items.length === 0 ? (
        <p className="text-sm text-muted">No webhooks yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {endpoints.data.items.map((endpoint) => (
            <li key={endpoint.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-all font-mono text-sm text-ink">{endpoint.url}</p>
                {endpoint.active ? <StatusPill tone="ok">On</StatusPill> : <StatusPill tone="neutral">Off</StatusPill>}
              </div>
              <p className="mt-1 text-sm text-muted">{endpoint.events.map((type) => EVENT_LABELS[type] ?? type).join(', ')}</p>
              {canWrite ? (
                <div className="mt-2 flex flex-wrap gap-3">
                  <Button variant="secondary" loading={toggle.isPending && toggle.variables?.id === endpoint.id} onClick={() => toggle.mutate(endpoint)}>
                    {endpoint.active ? 'Turn off' : 'Turn on'}
                  </Button>
                  <Button variant="danger" onClick={() => setRemoving(endpoint)}>Remove</Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {toggle.error instanceof ApiError ? <div className="mt-3"><Banner tone="danger" title={toggle.error.message} /></div> : null}
      <AddEndpointDialog open={adding} onClose={() => setAdding(false)} />
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Remove this webhook?">
        <p className="break-all text-sm text-muted">Events stop going to <span className="font-mono">{removing?.url}</span> and its delivery history is deleted.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing.id)}>Remove</Button>
        </div>
      </Dialog>
    </Card>
  );
}

const DELIVERY_TONE = { delivered: 'ok', pending: 'warn', failed: 'bad' } as const;
const DELIVERY_LABEL = { delivered: 'Delivered', pending: 'Waiting', failed: 'Gave up' } as const;

function DeliveriesCard() {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [status, setStatus] = useState('');
  const deliveries = useQuery({
    queryKey: ['gw-deliveries', status],
    queryFn: () => api.get<DeliveryList>(`/webhooks/deliveries?limit=30${status ? `&status=${status}` : ''}`),
    refetchInterval: 8000,
  });
  const replay = useMutation({
    mutationFn: (id: string) => api.post(`/webhooks/deliveries/${id}/replay`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-deliveries'] }),
  });
  return (
    <Card title="Recent deliveries" description="Failed events can be sent again by hand.">
      <SelectField label="Show" value={status} className="mb-4 max-w-xs" onChange={(event) => setStatus(event.target.value)}
        options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Waiting' }, { value: 'delivered', label: 'Delivered' }, { value: 'failed', label: 'Gave up' }]} />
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
                <p className="text-sm font-medium text-ink">{EVENT_LABELS[delivery.eventType] ?? delivery.eventType}</p>
                <StatusPill tone={DELIVERY_TONE[delivery.status]}>{DELIVERY_LABEL[delivery.status]}</StatusPill>
              </div>
              <p className="text-sm text-muted">
                {delivery.attempts} {delivery.attempts === 1 ? 'attempt' : 'attempts'}
                {delivery.lastStatusCode ? ` · status ${delivery.lastStatusCode}` : ''}
                {' · '}<time dateTime={delivery.createdAt} title={absoluteTime(delivery.createdAt)}>{relativeTime(delivery.createdAt)}</time>
              </p>
              {delivery.lastError && delivery.status !== 'delivered' ? <p className="text-sm text-muted">{delivery.lastError}</p> : null}
              {canWrite && delivery.status !== 'pending' ? (
                <div className="mt-2">
                  <Button variant="secondary" icon={RotateCw} loading={replay.isPending && replay.variables === delivery.id} onClick={() => replay.mutate(delivery.id)}>
                    Send again
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {replay.error instanceof ApiError ? <div className="mt-3"><Banner tone="danger" title={replay.error.message} /></div> : null}
    </Card>
  );
}

export function WebhooksPage() {
  return (
    <>
      <PageHeader title="Webhooks" helper="Get a signed request at your own address when a message arrives or a session changes." />
      <div className="space-y-6">
        <EndpointsCard />
        <DeliveriesCard />
      </div>
    </>
  );
}
