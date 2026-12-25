import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { Dialog } from '../components/dialog';
import { TextField } from '../components/field';
import { SecretReveal } from '../components/secret-reveal';
import { SelectField } from '../components/select-field';
import { StatusPill } from '../components/status-pill';
import { useToast } from '../components/toast';
import { ApiError, api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { absoluteTime, relativeTime } from '../lib/format';

interface Guest {
  id: string;
  label: string;
  createdBy: string | null;
  expiresAt: string;
  lastSeenAt: string | null;
  status: 'active' | 'expired' | 'revoked';
}
interface Made {
  id: string;
  code: string;
  expiresAt: string;
}

const EXPIRIES = [
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: 'custom', label: 'Custom (up to 30 days)' },
];

/** Temporary read-only viewers. Owners and admins see this on the Members page. */
export function GuestsCard() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [expiry, setExpiry] = useState('1d');
  const [days, setDays] = useState('2');
  const [made, setMade] = useState<Made | null>(null);

  const list = useQuery({
    queryKey: ['guests'],
    queryFn: () => api.get<{ items: Guest[] }>('/members/guests'),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['guests'] });
  const invite = useMutation({
    mutationFn: () =>
      api.post<Made>('/members/guests', {
        label,
        expiry,
        ...(expiry === 'custom' ? { customMinutes: Math.round(Number(days) * 1440) } : {}),
      }),
    onSuccess: (data) => {
      setMade(data);
      setLabel('');
      refresh();
    },
    onError: (err) =>
      toast.show(err instanceof ApiError ? err.message : 'Could not create the invite.', 'danger'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/members/guests/${id}`),
    onSuccess: () => {
      refresh();
      toast.show('Guest access ended.', 'success');
    },
    onError: (err) =>
      toast.show(err instanceof ApiError ? err.message : 'Could not revoke access.', 'danger'),
  });

  const link = made
    ? `${window.location.origin}${runtimeConfig().guestPath}/login#${made.code}`
    : '';
  const close = () => {
    setOpen(false);
    setMade(null);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    invite.mutate();
  };
  const items = list.data?.items ?? [];

  return (
    <div className="mt-8">
      <Card
        title="Guests"
        description="Temporary viewers. They see the same screens as a read only member, with sensitive details hidden, and their access ends by itself."
      >
        <div className="mb-4">
          <Button icon={UserPlus} onClick={() => setOpen(true)}>
            Invite guest
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-muted">No guests yet.</p>
        ) : (
          <ul className="space-y-3" aria-label="Guests">
            {items.map((g) => (
              <li key={g.id} className="rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="break-all font-semibold text-ink">{g.label}</p>
                  <StatusPill
                    tone={g.status === 'active' ? 'ok' : g.status === 'revoked' ? 'bad' : 'neutral'}
                  >
                    {g.status === 'active'
                      ? 'Active'
                      : g.status === 'revoked'
                        ? 'Revoked'
                        : 'Expired'}
                  </StatusPill>
                </div>
                <p className="mt-1 text-sm text-muted">
                  Invited by {g.createdBy ?? 'a removed member'} · ends{' '}
                  <time dateTime={g.expiresAt} title={absoluteTime(g.expiresAt)}>
                    {relativeTime(g.expiresAt)}
                  </time>{' '}
                  · {g.lastSeenAt ? `last seen ${relativeTime(g.lastSeenAt)}` : 'never signed in'}
                </p>
                {g.status === 'active' ? (
                  <div className="mt-2">
                    <Button
                      variant="secondary"
                      loading={revoke.isPending && revoke.variables === g.id}
                      onClick={() => revoke.mutate(g.id)}
                    >
                      Revoke now
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={open} onClose={close} title={made ? 'Guest invite' : 'Invite a guest'}>
        {made ? (
          <div className="space-y-4">
            <p className="text-sm text-ink">
              Share this once. It is not shown again. Access ends {absoluteTime(made.expiresAt)}.
            </p>
            <SecretReveal label="guest link" secret={link} />
            <SecretReveal label="access code" secret={made.code} />
            <div className="flex justify-end">
              <Button onClick={close}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <TextField
              label="Who is this for?"
              helper="Shown in the guests list, for example Auditor."
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
              required
            />
            <SelectField
              label="Access lasts"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              options={EXPIRIES}
            />
            {expiry === 'custom' ? (
              <TextField
                label="Days (up to 30)"
                type="number"
                min={0.01}
                max={30}
                step="any"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            ) : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" type="button" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={invite.isPending}>
                Create invite
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
