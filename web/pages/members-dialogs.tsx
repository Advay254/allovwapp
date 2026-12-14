import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  MEMBER_USERNAME_PATTERN,
  type Member,
  type MemberCreated,
  type WorkspaceRole,
} from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { TextField } from '../components/field';
import { SecretReveal } from '../components/secret-reveal';
import { SelectField } from '../components/select-field';
import { ApiError, api } from '../lib/api';
import { ROLE_HELP, ROLE_LABELS, assignableRoles } from '../lib/roles';

const NAME = new RegExp(MEMBER_USERNAME_PATTERN);

/** Creates a member. The temporary password is shown once, after creation. */
export function AddMemberDialog({
  open,
  onClose,
  actor,
}: {
  open: boolean;
  onClose: () => void;
  actor: WorkspaceRole | undefined;
}) {
  const queryClient = useQueryClient();
  const roles = assignableRoles(actor);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('developer');
  const create = useMutation({
    mutationFn: () =>
      api.post<MemberCreated>('/members', { username: username.trim().toLowerCase(), role }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['members'] }),
  });
  const close = () => {
    setUsername('');
    setRole('developer');
    create.reset();
    onClose();
  };
  const name = username.trim().toLowerCase();
  const invalid = !NAME.test(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) create.mutate();
  };
  return (
    <Dialog open={open} onClose={close} title={create.data ? 'Temporary password' : 'Add a member'}>
      {create.data ? (
        <div className="space-y-4">
          <SecretReveal label="temporary password" secret={create.data.temporaryPassword} />
          <p className="text-sm text-muted">
            Give it to <span className="font-mono">{create.data.member.username}</span> yourself.
            They must choose their own password the first time they sign in.
          </p>
          <div className="flex justify-end">
            <Button onClick={close}>I have copied it</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <TextField
            label="Username"
            info="What this person types to sign in."
            name="memberUsername"
            value={username}
            maxLength={32}
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            helper="3 to 32 letters, digits, dots, dashes or underscores."
            error={
              username && invalid
                ? 'Use lowercase letters, digits, dots, dashes or underscores.'
                : null
            }
            onChange={(e) => setUsername(e.target.value)}
          />
          <SelectField
            label="Role"
            info="Decides what this person may see and change."
            value={role}
            helper={ROLE_HELP[role]}
            options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            onChange={(e) => setRole(e.target.value as WorkspaceRole)}
          />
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
              Add member
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function ChangeRoleDialog({
  member,
  onClose,
  actor,
  onDone,
}: {
  member: Member | null;
  onClose: () => void;
  actor: WorkspaceRole | undefined;
  onDone: (text: string) => void;
}) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const chosen = role ?? member?.role ?? 'developer';
  const save = useMutation({
    mutationFn: () => api.patch<Member>(`/members/${member?.id ?? ''}`, { role: chosen }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['members'] });
      onDone(`${member?.username ?? 'Member'} is now ${ROLE_LABELS[chosen].toLowerCase()}.`);
      close();
    },
  });
  const close = () => {
    setRole(null);
    save.reset();
    onClose();
  };
  return (
    <Dialog open={member !== null} onClose={close} title="Change role">
      <div className="space-y-4">
        <SelectField
          label={`Role for ${member?.username ?? ''}`}
          value={chosen}
          helper={ROLE_HELP[chosen]}
          options={assignableRoles(actor).map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          onChange={(e) => setRole(e.target.value as WorkspaceRole)}
        />
        <div aria-live="polite">
          {save.error instanceof ApiError ? (
            <Banner tone="warning" title={save.error.message} />
          ) : null}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={chosen === member?.role}
            onClick={() => save.mutate()}
          >
            Save role
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
