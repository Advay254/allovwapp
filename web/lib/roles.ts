import type { WorkspaceRole } from '@allov/shared';

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  developer: 'Developer',
  read_only: 'Read only',
  guest: 'Guest',
};

export const ROLE_HELP: Record<WorkspaceRole, string> = {
  owner: 'Everything. There is only one owner.',
  admin: 'Manages developers and read only members, and confirms destructive actions.',
  developer: 'Builds flows, keys and webhooks. Cannot delete or manage people.',
  read_only: 'Looks at everything. Changes nothing.',
  guest: 'Temporary viewer with sensitive details hidden.',
};

/** Roles an acting role may hand out. Admins hand out developer and read only. */
export function assignableRoles(actor: WorkspaceRole | undefined): WorkspaceRole[] {
  if (actor === 'owner') return ['admin', 'developer', 'read_only'];
  if (actor === 'admin') return ['developer', 'read_only'];
  return [];
}
