import { useQuery } from '@tanstack/react-query';
import type { Profile } from '@allov/shared';
import { Card } from '../components/card';
import { ErrorBlock } from '../components/error-block';
import { PageHeader } from '../components/page-header';
import { CardSkeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { absoluteTime, relativeTime } from '../lib/format';
import { ROLE_LABELS } from '../lib/roles';
import { SettingsPassword } from './settings-password';
import { SettingsSecurity } from './settings-security';

/** Your own account: who you are, your password and the browsers you are signed in on. */
export function ProfilePage() {
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/profile') });
  return (
    <>
      <PageHeader
        title="Profile"
        helper="Your account, your password and the browsers where you are signed in."
      />
      <div className="space-y-6">
        {profile.isPending ? (
          <CardSkeleton rows={2} />
        ) : profile.isError ? (
          <ErrorBlock error={profile.error} onRetry={() => void profile.refetch()} />
        ) : (
          <Card title="Account" description="Ask an owner or admin to change your role.">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-muted">Username</dt>
                <dd className="mt-1 break-all font-mono text-sm text-ink">
                  {profile.data.username}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Role</dt>
                <dd className="mt-1 text-sm text-ink">{ROLE_LABELS[profile.data.role]}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Member since</dt>
                <dd className="mt-1 text-sm text-ink">{absoluteTime(profile.data.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Last sign in</dt>
                <dd className="mt-1 text-sm text-ink">
                  {profile.data.lastSignInAt ? relativeTime(profile.data.lastSignInAt) : 'Now'}
                </dd>
              </div>
            </dl>
          </Card>
        )}
        <SettingsPassword />
        <SettingsSecurity />
      </div>
    </>
  );
}
