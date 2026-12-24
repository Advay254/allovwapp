import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { API_KEY_SCOPES, type ApiKeyCreated, type ApiKeyDto, type ApiKeyList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SecretReveal } from '../components/secret-reveal';
import { CardSkeleton } from '../components/skeleton';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { SCOPE_LABELS, absoluteTime, relativeTime } from '../lib/format';
import { useCanConfirm, useCanWrite } from '../lib/use-write-access';

function CreateKeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const create = useMutation({
    mutationFn: () =>
      api.post<ApiKeyCreated>('/api-keys', { name: name.replace(/\s+/g, ' ').trim(), scopes }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['gw-keys'] }),
  });
  const close = () => {
    setName('');
    setScopes([]);
    create.reset();
    onClose();
  };
  const trimmed = name.replace(/\s+/g, ' ').trim();
  const invalid = trimmed.length === 0 || trimmed.length > 60 || scopes.length === 0;
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) create.mutate();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={create.data ? 'Your new API key' : 'Create an API key'}
    >
      {create.data ? (
        <div className="space-y-4">
          <SecretReveal label="API key" secret={create.data.secret} />
          <p className="text-sm text-muted">
            Send it as <span className="font-mono">Authorization: Bearer &lt;key&gt;</span>.
          </p>
          <div className="flex justify-end">
            <Button onClick={close}>I have copied it</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <TextField
            label="Name"
            info="A reminder of what uses this key."
            name="keyName"
            value={name}
            maxLength={60}
            autoFocus
            helper="Where the key will be used, for example Order system."
            onChange={(event) => setName(event.target.value)}
          />
          <fieldset>
            <legend className="text-sm font-medium text-ink">What the key may do</legend>
            <div className="mt-2 space-y-1">
              {API_KEY_SCOPES.map((scope) => (
                <label key={scope} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={scopes.includes(scope)}
                    onChange={(event) =>
                      setScopes(
                        event.target.checked
                          ? [...scopes, scope]
                          : scopes.filter((s) => s !== scope),
                      )
                    }
                  />
                  <span>
                    {SCOPE_LABELS[scope]}{' '}
                    <span className="font-mono text-xs text-muted">{scope}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-sm text-muted">Give the key only what it needs.</p>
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
              Create key
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const canConfirm = useCanConfirm();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyDto | null>(null);
  const keys = useQuery({ queryKey: ['gw-keys'], queryFn: () => api.get<ApiKeyList>('/api-keys') });
  return (
    <>
      <PageHeader
        title="API keys"
        helper="Keys let your own software call this service. Each key has only the permissions you give it."
      />
      {canWrite ? (
        <div className="mb-4">
          <Button icon={Plus} onClick={() => setCreating(true)}>
            Create API key
          </Button>
        </div>
      ) : null}
      {keys.isPending ? (
        <CardSkeleton rows={3} />
      ) : keys.isError ? (
        <ErrorBlock error={keys.error} onRetry={() => void keys.refetch()} />
      ) : keys.data.items.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
          <p className="font-display text-lg font-semibold">No API keys</p>
          <p className="mt-1 text-sm text-muted">
            Create a key to send messages or read sessions from your own software.
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {keys.data.items.map((key) => (
            <li
              key={key.id}
              className="rounded-lg border-l-[6px] border-link bg-surface p-4 shadow-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-display text-base font-semibold">
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  {key.name}
                </p>
                {key.revokedAt ? (
                  <StatusPill tone="bad">Revoked</StatusPill>
                ) : key.expiresAt && Date.parse(key.expiresAt) <= Date.now() ? (
                  <StatusPill tone="bad">Expired</StatusPill>
                ) : (
                  <StatusPill tone="ok">Active</StatusPill>
                )}
              </div>
              <p className="mt-2 rounded-md border border-dashed border-line-strong bg-soft-info px-3 py-1.5 font-mono text-sm">
                {key.prefix}...
              </p>
              <p className="mt-2 text-sm text-muted">
                {key.scopes.map((scope) => SCOPE_LABELS[scope] ?? scope).join(', ')}
              </p>
              <p className="mt-1 text-xs text-muted">
                Created{' '}
                <time dateTime={key.createdAt} title={absoluteTime(key.createdAt)}>
                  {relativeTime(key.createdAt)}
                </time>
                {' · '}
                {key.lastUsedAt ? (
                  <>
                    last used{' '}
                    <time dateTime={key.lastUsedAt} title={absoluteTime(key.lastUsedAt)}>
                      {relativeTime(key.lastUsedAt)}
                    </time>
                  </>
                ) : (
                  'never used'
                )}
                {key.expiresAt ? (
                  <>
                    {' · '}
                    expires <time dateTime={key.expiresAt}>{absoluteTime(key.expiresAt)}</time>
                  </>
                ) : null}
              </p>
              {canConfirm && !key.revokedAt ? (
                <div className="mt-3">
                  <Button variant="danger" onClick={() => setRevoking(key)}>
                    Revoke
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <CreateKeyDialog open={creating} onClose={() => setCreating(false)} />
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title="Revoke this key?"
        description={`Anything that uses "${revoking?.name ?? ''}" stops working at once. This cannot be undone.`}
        action="api_key.revoke"
        targetId={revoking?.id ?? 'none'}
        confirmLabel="Revoke key"
        run={async (token) => {
          if (!revoking) return;
          await api.del<ApiKeyDto>(`/api-keys/${revoking.id}`, { confirm: token });
          void queryClient.invalidateQueries({ queryKey: ['gw-keys'] });
        }}
      />
    </>
  );
}
