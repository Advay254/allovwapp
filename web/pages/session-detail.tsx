import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MASK, Masked } from '../lib/masked';
import { ArrowLeft, LogOut, Plug, PlugZap, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useBreadcrumbLabel } from '../components/breadcrumbs';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { GatewaySession } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card, Stat } from '../components/card';
import { ConfirmDialog } from '../components/confirm-dialog';
import { ErrorBlock } from '../components/error-block';
import { SessionStatus } from '../components/session-status';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { absoluteTime, closeCodeLabel, relativeTime, sessionStatusInfo } from '../lib/format';
import { useDocumentTitle } from '../lib/use-title';
import { useCanConfirm } from '../lib/use-write-access';
import { AutomationPanel } from './session-automation';
import { SafetyCard } from './session-safety';
import { SessionHistory } from './session-history';
import { SessionLinkPanel } from './session-link-panel';

type Confirm = 'logout' | 'disconnect' | 'delete' | null;

export function SessionDetailPage() {
  const { id = '' } = useParams();
  const { prefix } = runtimeConfig();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canConfirm = useCanConfirm();
  const [confirm, setConfirm] = useState<Confirm>(null);

  const session = useQuery({
    queryKey: ['gw-session', id],
    queryFn: () => api.get<GatewaySession>(`/sessions/${id}`),
    refetchInterval: 4000,
  });
  useDocumentTitle(session.data?.name ?? 'Session');
  useBreadcrumbLabel(session.data?.name);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gw-session', id] });
    void queryClient.invalidateQueries({ queryKey: ['gw-sessions'] });
    void queryClient.invalidateQueries({ queryKey: ['gw-events', id] });
  };
  const connect = useMutation({
    mutationFn: () => api.post<GatewaySession>(`/sessions/${id}/connect`),
    onSuccess: refresh,
  });
  const confirmed = (kind: 'disconnect' | 'logout') => async (token: string) => {
    await api.post<GatewaySession>(`/sessions/${id}/${kind}`, {}, { confirm: token });
    refresh();
  };
  const removeConfirmed = async (token: string) => {
    await api.del<{ ok: boolean; pending: boolean }>(`/sessions/${id}`, { confirm: token });
    void queryClient.invalidateQueries({ queryKey: ['gw-sessions'] });
    navigate(`${prefix}/sessions`);
  };

  const back = (
    <Link
      to={`${prefix}/sessions`}
      className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      All sessions
    </Link>
  );

  if (session.isPending) {
    return (
      <>
        {back}
        <CardSkeleton rows={5} />
      </>
    );
  }
  if (session.isError) {
    const notFound = session.error instanceof ApiError && session.error.status === 404;
    return (
      <>
        {back}
        {notFound ? (
          <Banner tone="warning" title="That session was not found">
            It may have been deleted.
          </Banner>
        ) : (
          <ErrorBlock error={session.error} onRetry={() => void session.refetch()} />
        )}
      </>
    );
  }

  const data = session.data;
  const info = sessionStatusInfo(data.status);
  const online = ['connected', 'connecting', 'reconnecting', 'qr_required'].includes(data.status);
  const removing =
    data.desiredState === 'logout_requested' || data.desiredState === 'delete_requested';
  const note = data.lastError ?? closeCodeLabel(data.lastCloseCode);

  return (
    <>
      {back}
      <header className="mb-6">
        <h1 className="font-display text-2xl font-semibold text-ink">{data.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <SessionStatus status={data.status} />
          <span className="text-sm text-muted">{info.help}</span>
        </div>
      </header>

      <div className="space-y-6">
        {note && ['error', 'logged_out', 'disconnected', 'reconnecting'].includes(data.status) ? (
          <Banner
            tone={data.status === 'reconnecting' ? 'warning' : 'danger'}
            title="Last note from the connection"
          >
            {note}
          </Banner>
        ) : null}
        {removing ? (
          <Banner tone="info" title="Working on it">
            This session is being{' '}
            {data.desiredState === 'delete_requested' ? 'deleted' : 'logged out'}. The page updates
            when it is done.
          </Banner>
        ) : null}

        {data.linked ? <SafetyCard sessionId={id} /> : null}
        <Card title="Details">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Stat label="Phone number">
              {data.phoneNumber ? (
                data.phoneNumber === MASK ? (
                  <Masked>{MASK}</Masked>
                ) : (
                  `+${data.phoneNumber}`
                )
              ) : (
                'Not linked'
              )}
            </Stat>
            <Stat label="Linked">
              {data.linkedAt ? (
                <time dateTime={data.linkedAt} title={absoluteTime(data.linkedAt)}>
                  {relativeTime(data.linkedAt)}
                </time>
              ) : (
                'No'
              )}
            </Stat>
            <Stat label="Last online">
              {data.lastConnectedAt ? (
                <time dateTime={data.lastConnectedAt} title={absoluteTime(data.lastConnectedAt)}>
                  {relativeTime(data.lastConnectedAt)}
                </time>
              ) : (
                'Never'
              )}
            </Stat>
          </dl>
          {data.linked ? (
            <p className="mt-4 text-sm text-muted">
              Resend requests from WhatsApp: {data.retriesAnswered} answered,{' '}
              {data.retriesUnanswered} not answered.{' '}
              <a
                href={`/api/v1/sessions/${data.id}/contacts.csv`}
                className="inline-flex min-h-11 items-center"
                download
              >
                Download contacts (CSV)
              </a>
            </p>
          ) : null}
          {canConfirm && data.linked && !removing ? (
            <div className="mt-5 flex flex-wrap gap-3">
              {online ? (
                <Button variant="secondary" icon={Plug} onClick={() => setConfirm('disconnect')}>
                  Disconnect
                </Button>
              ) : (
                <Button icon={PlugZap} loading={connect.isPending} onClick={() => connect.mutate()}>
                  Connect
                </Button>
              )}
              <Button variant="secondary" icon={LogOut} onClick={() => setConfirm('logout')}>
                Log out phone
              </Button>
            </div>
          ) : null}
          <div aria-live="polite" className="mt-3">
            {connect.error instanceof ApiError ? (
              <Banner tone="warning" title={connect.error.message} />
            ) : null}
          </div>
        </Card>

        <SessionLinkPanel session={data} />
        <AutomationPanel session={data} />
        <SessionHistory sessionId={data.id} />

        {canConfirm && !removing ? (
          <Card
            title="Delete session"
            description="Removes the session, its stored credentials and its messages. This cannot be undone."
          >
            <Button variant="danger" icon={Trash2} onClick={() => setConfirm('delete')}>
              Delete session
            </Button>
          </Card>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirm === 'disconnect'}
        onClose={() => setConfirm(null)}
        title="Disconnect this session?"
        description="The connection is closed and stays closed until you connect it again. The phone stays linked."
        action="session.disconnect"
        targetId={id}
        confirmLabel="Disconnect"
        run={confirmed('disconnect')}
      />
      <ConfirmDialog
        open={confirm === 'logout'}
        onClose={() => setConfirm(null)}
        title="Log out this phone?"
        description="The phone is unlinked from WhatsApp and the stored credentials are deleted. To use the number again you link it again."
        action="session.logout"
        targetId={id}
        confirmLabel="Log out"
        run={confirmed('logout')}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title="Delete this session?"
        description={`${data.linked ? 'The phone is logged out first. ' : ''}The session, its credentials and its messages are removed for good.`}
        action="session.delete"
        targetId={id}
        confirmLabel="Delete session"
        run={removeConfirmed}
      />
    </>
  );
}
