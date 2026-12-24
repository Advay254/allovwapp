import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Member, MemberList, MemberPasswordResetResult } from '@allov/shared';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { DataTable, type Column } from '../components/data-table';
import { Dialog } from '../components/dialog';
import { PageHeader } from '../components/page-header';
import { SecretReveal } from '../components/secret-reveal';
import { StatusPill } from '../components/status-pill';
import { useToast } from '../components/toast';
import { ApiError, api } from '../lib/api';
import { absoluteTime, relativeTime } from '../lib/format';
import { ROLE_LABELS } from '../lib/roles';
import { useSession } from '../lib/session';
import { GuestsCard } from './members-guests';
import { AddMemberDialog, ChangeRoleDialog } from './members-dialogs';

/** The same rules the server enforces, used here only to show the right buttons. */
function mayManage(actor: string | undefined, target: Member['role']): boolean {
  return (
    actor === 'owner' || (actor === 'admin' && (target === 'developer' || target === 'read_only'))
  );
}

export function MembersPage() {
  const session = useSession();
  const toast = useToast();
  const queryClient = useQueryClient();
  const me = session.data?.user.id;
  const actor = session.data?.workspaces[0]?.role;
  const [transferring, setTransferring] = useState<Member | null>(null);
  const allowed = actor === 'owner' || actor === 'admin';
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<Member | null>(null);
  const [resetting, setResetting] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [revealed, setRevealed] = useState<MemberPasswordResetResult | null>(null);
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<MemberList>('/members'),
    enabled: allowed,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['members'] });
  const toggle = useMutation({
    mutationFn: (m: Member) =>
      api.post<Member>(`/members/${m.id}/${m.status === 'active' ? 'disable' : 'enable'}`, {}),
    onSuccess: (m) => {
      refresh();
      toast.show(
        m.status === 'disabled'
          ? `${m.username} is disabled and signed out.`
          : `${m.username} can sign in again.`,
        'success',
      );
    },
    onError: (err) =>
      toast.show(err instanceof ApiError ? err.message : 'Could not change the member.', 'danger'),
  });

  const statusPill = (m: Member) =>
    m.status === 'disabled' ? (
      <StatusPill tone="bad">Disabled</StatusPill>
    ) : m.mustChangePassword ? (
      <StatusPill tone="warn">Waiting for first sign in</StatusPill>
    ) : (
      <StatusPill tone="ok">Active</StatusPill>
    );
  const columns: Array<Column<Member>> = [
    {
      key: 'username',
      header: 'Member',
      rowHeader: true,
      cell: (m) => (
        <span className="break-all">
          <span className="font-mono">{m.username}</span>
          {m.id === me ? <span className="ml-2 text-xs text-muted">(you)</span> : null}
        </span>
      ),
    },
    { key: 'role', header: 'Role', cell: (m) => ROLE_LABELS[m.role] },
    {
      key: 'status',
      header: 'Status',
      cell: (m) => statusPill(m),
    },
    {
      key: 'last',
      header: 'Last sign in',
      cell: (m) =>
        m.lastSignInAt ? (
          <time dateTime={m.lastSignInAt} title={absoluteTime(m.lastSignInAt)}>
            {relativeTime(m.lastSignInAt)}
          </time>
        ) : (
          'Never'
        ),
    },
    { key: 'by', header: 'Added by', cell: (m) => m.createdBy ?? 'Setup' },
    {
      key: 'actions',
      header: '',
      cell: (m) => actions(m, 'justify-end'),
    },
  ];
  const actions = (m: Member, align: string) =>
    m.id === me || !mayManage(actor, m.role) ? null : (
      <div className={`flex flex-wrap gap-2 ${align}`}>
        <Button variant="secondary" onClick={() => setChanging(m)}>
          Role
        </Button>
        <Button
          variant="secondary"
          loading={toggle.isPending && toggle.variables?.id === m.id}
          onClick={() => toggle.mutate(m)}
        >
          {m.status === 'active' ? 'Disable' : 'Enable'}
        </Button>
        {actor === 'owner' && m.role === 'admin' && m.status === 'active' ? (
          <Button variant="secondary" onClick={() => setTransferring(m)}>
            Make owner
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => setResetting(m)}>
          Reset password
        </Button>
        <Button variant="danger" onClick={() => setRemoving(m)}>
          Remove
        </Button>
      </div>
    );

  if (!allowed) {
    return (
      <>
        <PageHeader title="Members" helper="Only owners and admins manage members." />
        <p className="rounded-lg border border-line bg-surface p-5 text-base text-ink">
          Ask an owner or admin if you need access for someone.
        </p>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Members"
        helper="People who can sign in to this dashboard. Each person has their own password and role."
      />
      <div className="mb-4">
        <Button icon={Plus} onClick={() => setAdding(true)}>
          Add member
        </Button>
      </div>
      <ul
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        aria-label="Members of this workspace"
      >
        {(members.data?.items ?? []).map((m) => (
          <li key={m.id} className="rounded-lg bg-surface p-4 shadow-card">
            <span
              aria-hidden="true"
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-deep text-base font-extrabold uppercase text-white shadow-lg shadow-blue-900/25"
            >
              {m.username.slice(0, 1)}
            </span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-all font-mono text-base font-semibold text-ink">
                {m.username}
                {m.id === me ? (
                  <span className="ml-2 font-sans text-xs font-normal text-muted">(you)</span>
                ) : null}
              </p>
              {statusPill(m)}
            </div>
            <p className="mt-1 text-sm text-muted">
              {ROLE_LABELS[m.role]}
              {' · '}
              {m.lastSignInAt ? `signed in ${relativeTime(m.lastSignInAt)}` : 'never signed in'}
              {m.createdBy ? ` · added by ${m.createdBy}` : ''}
            </p>
            <div className="mt-3">{actions(m, '')}</div>
          </li>
        ))}
      </ul>
      {members.data ? null : (
        <DataTable
          caption="Members of this workspace"
          columns={columns}
          rows={[]}
          rowKey={(m) => m.id}
          loading={members.isPending}
          error={members.error}
          onRetry={() => void members.refetch()}
          minWidth="52rem"
          empty="No members yet."
        />
      )}
      <AddMemberDialog open={adding} onClose={() => setAdding(false)} actor={actor} />
      <ChangeRoleDialog
        member={changing}
        actor={actor}
        onClose={() => setChanging(null)}
        onDone={(t) => toast.show(t, 'success')}
      />
      <ConfirmDialog
        open={resetting !== null}
        onClose={() => setResetting(null)}
        title="Reset this password?"
        description={`${resetting?.username ?? ''} is signed out everywhere and gets a new temporary password. Enter your own password to continue.`}
        action="member.reset_password"
        targetId={resetting?.id ?? 'none'}
        confirmLabel="Reset password"
        run={async (token) => {
          if (!resetting) return;
          setRevealed(
            await api.post<MemberPasswordResetResult>(
              `/members/${resetting.id}/reset-password`,
              {},
              { confirm: token },
            ),
          );
          refresh();
        }}
      />
      <ConfirmDialog
        open={transferring !== null}
        onClose={() => setTransferring(null)}
        title="Hand over ownership?"
        description={`${transferring?.username ?? ''} becomes the only owner and you become an admin. Only they can hand it back. Enter your own password to continue.`}
        action="member.transfer_ownership"
        targetId={transferring?.id ?? 'none'}
        confirmLabel="Make owner"
        run={async (token) => {
          if (!transferring) return;
          await api.post(`/members/${transferring.id}/transfer-ownership`, {}, { confirm: token });
          void queryClient.invalidateQueries();
          toast.show('Ownership handed over.', 'success');
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this member?"
        description={`${removing?.username ?? ''} loses access at once and is signed out everywhere. This cannot be undone.`}
        action="member.remove"
        targetId={removing?.id ?? 'none'}
        confirmLabel="Remove member"
        run={async (token) => {
          if (!removing) return;
          await api.del(`/members/${removing.id}`, { confirm: token });
          refresh();
          toast.show(`${removing.username} was removed.`, 'success');
        }}
      />
      <GuestsCard />
      <Dialog
        open={revealed !== null}
        onClose={() => setRevealed(null)}
        title="New temporary password"
      >
        {revealed ? (
          <div className="space-y-4">
            <SecretReveal label="temporary password" secret={revealed.temporaryPassword} />
            <div className="flex justify-end">
              <Button onClick={() => setRevealed(null)}>I have copied it</Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
