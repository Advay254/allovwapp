import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  WEBHOOK_EVENT_TYPES,
  type GatewaySessionList,
  type WebhookEndpointCreated,
  type WebhookEndpointDto,
  type WebhookEndpointList,
} from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SecretReveal } from '../components/secret-reveal';
import { SelectField } from '../components/select-field';
import { CardSkeleton } from '../components/skeleton';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { EVENT_LABELS } from '../lib/format';
import { useCanConfirm, useCanWrite } from '../lib/use-write-access';

import { DeliveriesCard } from './webhook-deliveries';

function AddEndpointDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>([...WEBHOOK_EVENT_TYPES]);
  const [sessionId, setSessionId] = useState('');
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: () =>
      api.post<WebhookEndpointCreated>('/webhooks', {
        url: url.trim(),
        events,
        ...(sessionId ? { sessionId } : {}),
      }),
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
            Every request carries an <span className="font-mono">X-Allov-Signature</span> header.
            Check it with this secret before you trust the request.
          </p>
          <div className="flex justify-end">
            <Button onClick={close}>I have copied it</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <TextField
            label="Endpoint address"
            info="Events are sent to this web address."
            name="webhookUrl"
            type="url"
            value={url}
            autoFocus
            placeholder="https://example.com/hooks/allov"
            helper="A public address. Private and internal addresses are refused."
            onChange={(event) => setUrl(event.target.value)}
          />
          <SelectField
            label="Session"
            info="Only events from this number are sent, or all."
            value={sessionId}
            onChange={(event) => setSessionId(event.target.value)}
            options={[
              { value: '', label: 'Every session' },
              ...(sessions.data?.items ?? []).map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <fieldset>
            <legend className="text-sm font-medium text-ink">Events to send</legend>
            <div className="mt-2 space-y-1">
              {WEBHOOK_EVENT_TYPES.map((type) => (
                <label key={type} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={events.includes(type)}
                    onChange={(event) =>
                      setEvents(
                        event.target.checked ? [...events, type] : events.filter((e) => e !== type),
                      )
                    }
                  />
                  <span>
                    {EVENT_LABELS[type]}{' '}
                    <span className="font-mono text-xs text-muted">{type}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div aria-live="polite">
            {create.error instanceof ApiError ? (
              <Banner tone="warning" title={create.error.message} />
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={invalid}>
              Add webhook
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function EndpointsCard() {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const canConfirm = useCanConfirm();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<WebhookEndpointDto | null>(null);
  const endpoints = useQuery({
    queryKey: ['gw-webhooks'],
    queryFn: () => api.get<WebhookEndpointList>('/webhooks'),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['gw-webhooks'] });
  const toggle = useMutation({
    mutationFn: (endpoint: WebhookEndpointDto) =>
      api.patch<WebhookEndpointDto>(`/webhooks/${endpoint.id}`, { active: !endpoint.active }),
    onSuccess: refresh,
  });
  const test = useMutation({
    mutationFn: (id: string) => api.post(`/webhooks/${id}/test`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-deliveries'] }),
  });
  return (
    <Card
      title="Endpoints"
      description="Where events are sent. Each event is stored first, then delivered, and retried up to 8 times."
    >
      {canWrite ? (
        <div className="mb-4">
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Add webhook
          </Button>
        </div>
      ) : null}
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
                {endpoint.active ? (
                  <StatusPill tone="ok">On</StatusPill>
                ) : (
                  <StatusPill tone="neutral">Off</StatusPill>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">
                {endpoint.events.map((type) => EVENT_LABELS[type] ?? type).join(', ')}
              </p>
              <p className="text-sm text-muted">
                {endpoint.sessionId ? 'One session only' : 'Every session'}
              </p>
              {canWrite ? (
                <div className="mt-2 flex flex-wrap gap-3">
                  <Button
                    variant="secondary"
                    loading={toggle.isPending && toggle.variables?.id === endpoint.id}
                    onClick={() => toggle.mutate(endpoint)}
                  >
                    {endpoint.active ? 'Turn off' : 'Turn on'}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={Send}
                    loading={test.isPending && test.variables === endpoint.id}
                    onClick={() => test.mutate(endpoint.id)}
                  >
                    Send test event
                  </Button>
                  {canConfirm ? (
                    <Button variant="danger" onClick={() => setRemoving(endpoint)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {toggle.error instanceof ApiError ? (
        <div className="mt-3">
          <Banner tone="warning" title={toggle.error.message} />
        </div>
      ) : null}
      <AddEndpointDialog open={adding} onClose={() => setAdding(false)} />
      {test.error instanceof ApiError ? (
        <div className="mt-3">
          <Banner tone="warning" title={test.error.message} />
        </div>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this webhook?"
        description={`Events stop going to ${removing?.url ?? ''} and its delivery history is deleted.`}
        action="webhook.delete"
        targetId={removing?.id ?? 'none'}
        confirmLabel="Remove"
        run={async (token) => {
          if (!removing) return;
          await api.del<{ ok: boolean }>(`/webhooks/${removing.id}`, { confirm: token });
          refresh();
        }}
      />
    </Card>
  );
}

export function WebhooksPage() {
  return (
    <>
      <PageHeader
        title="Webhooks"
        helper="Get a signed request at your own address when a message arrives or a session changes."
      />
      <div className="grid items-start gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <EndpointsCard />
        <DeliveriesCard />
      </div>
    </>
  );
}
