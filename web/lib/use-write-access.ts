import { useSession } from './session';

/** Owners, admins and developers may change things. Read only people may not. */
export function useCanWrite(): boolean {
  const session = useSession();
  const role = session.data?.workspaces[0]?.role;
  return role === 'owner' || role === 'admin' || role === 'developer';
}

/** Only owners and admins confirm destructive actions with their password. */
export function useCanConfirm(): boolean {
  const session = useSession();
  const role = session.data?.workspaces[0]?.role;
  return role === 'owner' || role === 'admin';
}
