import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Plus } from 'lucide-react';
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {sessions.data.items.length} of {sessions.data.maxSessions} sessions used
            </p>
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
            <ul className="space-y-3">
              {sessions.data.items.map((session) => (
                <li key={session.id}>
                  <Link
                    to={`${prefix}/sessions/${session.id}`}
                    className="flex min-h-14 items-center gap-4 rounded-lg border border-line bg-surface p-4 text-ink no-underline shadow-card hover:bg-canvas"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-base font-semibold">
                        {session.name}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">
                        {session.phoneNumber ? `+${session.phoneNumber}` : 'No phone linked'}
                        {session.lastConnectedAt
                          ? ` · last online ${relativeTime(session.lastConnectedAt)}`
                          : ''}
                      </p>
                    </div>
                    <SessionStatus status={session.status} />
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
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
