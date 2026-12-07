import type { WorkspaceRole } from '@allov/shared';

/** Roles an admin may hand out and manage. Only an owner touches owner and admin. */
const ADMIN_MANAGES: ReadonlySet<WorkspaceRole> = new Set(['developer', 'read_only']);

/** True when the actor may create a member with this role, or change someone to it. */
export function canAssignRole(actor: WorkspaceRole, role: WorkspaceRole): boolean {
  if (actor === 'owner') return true;
  return actor === 'admin' && ADMIN_MANAGES.has(role);
}

/** True when the actor may change, disable, enable, reset or remove a member who holds this role. */
export function canManageMember(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  if (actor === 'owner') return true;
  return actor === 'admin' && ADMIN_MANAGES.has(target);
}

/** Only owners and admins reach the member screens at all. */
export function mayManageMembers(role: WorkspaceRole | null): boolean {
  return role === 'owner' || role === 'admin';
}
