import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GatewaySession, GatewaySessionList } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { SessionStatus } from '../components/session-status';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { relativeTime } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';

function AddSessionDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { prefix } = runtimeConfig();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: (value: string) => api.post<GatewaySession>('/sessions', { name: value }),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ['gw-sessions'] });
      onClose();
      navigate(`${prefix}/sessions/${session.id}`);
    },
  });
  const trimmed = name.replace(/\s+/g, ' ').trim();
  const invalid = trimmed.length === 0 || trimmed.length > 60;
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) create.mutate(trimmed);
  };
  return (
    <Dialog open={open} onClose={onClose} title="Add a session">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <TextField
          label="Session name"
          info="A label for this number. Only your team sees it."
          name="sessionName"
          value={name}
          maxLength={60}
          autoFocus
          helper="Something you will recognise, for example Support line. You link the phone on the next screen."
          onChange={(event) => {
            setName(event.target.value);
            create.reset();
          }}
        />
        <div aria-live="polite">
          {create.error instanceof ApiError ? (
            <Banner tone="warning" title={create.error.message} />
          ) : null}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={invalid}>
            Add session
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function SessionsPage() {
  const { prefix } = runtimeConfig();
  const canWrite = useCanWrite();
  const [adding, setAdding] = useState(false);
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
    refetchInterval: 5000,
  });
  const full = sessions.data ? sessions.data.items.length >= sessions.data.maxSessions : false;

  return (
    <>
      <PageHeader
        title="Sessions"
        helper="Each session is one WhatsApp number connected to this service."
      />
      {sessions.isPending ? (
        <CardSkeleton rows={4} />
      ) : sessions.isError ? (
        <ErrorBlock error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-4 shadow-card">
            <div>
              <p className="text-sm font-bold">
                {sessions.data.items.length} of {sessions.data.maxSessions} sessions used
              </p>
              <div aria-hidden="true" className="mt-2 flex gap-1">
                {Array.from({ length: Math.min(sessions.data.maxSessions, 20) }, (_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-5 rounded-full ${i < sessions.data.items.length ? 'bg-link' : 'bg-soft-info'}`}
                  />
                ))}
              </div>
            </div>
            {canWrite ? (
              <Button icon={Plus} onClick={() => setAdding(true)} disabled={full}>
                Add session
              </Button>
            ) : null}
          </div>
          {full && canWrite ? (
            <Banner tone="info" title="The session limit is reached">
              The service allows {sessions.data.maxSessions} sessions. Delete one or raise
              MAX_SESSIONS to add more.
            </Banner>
          ) : null}
          {sessions.data.items.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-card">
              <p className="font-display text-lg font-semibold">No sessions yet</p>
              <p className="mt-1 text-sm text-muted">
                {canWrite
                  ? 'Add a session, then link a phone to start sending and receiving.'
                  : 'An owner, admin or developer can add the first session.'}
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {sessions.data.items.map((session) => (
                <li key={session.id}>
                  <Link
                    to={`${prefix}/sessions/${session.id}`}
                    className="block overflow-hidden rounded-lg bg-surface text-ink no-underline shadow-card transition-transform hover:-translate-y-0.5 hover:shadow-pop"
                  >
                    <div className="relative bg-gradient-to-br from-deep to-blue-500 px-4 pb-7 pt-4 text-white">
                      <span
                        aria-hidden="true"
                        className="absolute right-0 top-0 h-full w-1/2 bg-white/10 [clip-path:polygon(100%_0,100%_100%,0_100%)]"
                      />
                      <p className="relative truncate text-base font-extrabold">{session.name}</p>
                      <p className="relative text-sm text-on-deep">
                        {session.phoneNumber ? `+${session.phoneNumber}` : 'No phone linked'}
                      </p>
                    </div>
                    <div className="relative -mt-3 flex items-center justify-between gap-2 rounded-t-lg bg-surface px-4 py-3">
                      <SessionStatus status={session.status} />
                      <span className="truncate text-xs text-muted">
                        {session.lastConnectedAt
                          ? `Online ${relativeTime(session.lastConnectedAt)}`
                          : 'Never online'}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <AddSessionDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
