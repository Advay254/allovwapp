import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Camera, Clock, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Profile } from '@allov/shared';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { useToast } from '../components/toast';
import { UserAvatar } from '../components/user-avatar';
import { api } from '../lib/api';
import { absoluteTime, relativeTime } from '../lib/format';
import { squarePhoto } from '../lib/photo';
import { ROLE_LABELS } from '../lib/roles';
import { SettingsPassword } from './settings-password';
import { SettingsSecurity } from './settings-security';

const TABS = [
  ['about', 'About'],
  ['password', 'Password'],
  ['devices', 'Devices'],
] as const;

function Header({ profile }: { profile: Profile }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['profile'] });
  const failed = (err: unknown) =>
    toast.show(err instanceof Error ? err.message : 'Could not change the photo.', 'danger');
  const save = useMutation({
    mutationFn: async (file: File) => api.putImage('/profile/avatar', await squarePhoto(file)),
    onSuccess: async () => {
      await refresh();
      toast.show('Photo updated.', 'success');
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => api.del('/profile/avatar'),
    onSuccess: async () => {
      setAsking(false);
      await refresh();
      toast.show('Photo removed.', 'success');
    },
    onError: failed,
  });

  return (
    <section
      aria-label="Your profile"
      className="overflow-hidden rounded-3xl border border-line bg-surface shadow-card"
    >
      <div className="relative h-32 bg-gradient-to-br from-[#10276f] via-deep to-blue-600 sm:h-44">
        <span className="absolute -right-8 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <span className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-brand/25" />
      </div>
      <div className="px-4 pb-5 sm:px-6">
        <div className="flex items-end justify-between gap-3">
          <div className="relative -mt-14">
            <UserAvatar
              name={profile.username}
              version={profile.photoVersion}
              className="h-28 w-28 border-4 border-surface text-4xl"
            />
            {profile.photoStorage ? (
              <button
                type="button"
                aria-label={profile.photoVersion ? 'Change photo' : 'Add photo'}
                disabled={save.isPending}
                onClick={() => input.current?.click()}
                className="soft-btn absolute bottom-0 right-0 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink"
              >
                <Camera className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : null}
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label="Profile photo file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) save.mutate(file);
                event.target.value = '';
              }}
            />
          </div>
          {profile.photoStorage && profile.photoVersion ? (
            <Button variant="secondary" icon={Trash2} onClick={() => setAsking(true)}>
              Remove photo
            </Button>
          ) : null}
        </div>
        <h1 className="mt-3 break-all font-display text-2xl font-extrabold text-ink">
          {profile.username}
        </h1>
        <p className="mt-1">
          <span className="rounded-full bg-soft-info px-3 py-1 text-xs font-bold text-link">
            {ROLE_LABELS[profile.role]}
          </span>
        </p>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          <li className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Joined{' '}
            {new Date(profile.createdAt).toLocaleDateString([], {
              month: 'long',
              year: 'numeric',
            })}
          </li>
          <li className="flex items-center gap-1.5">
            <Clock className="h-4 w-4" aria-hidden="true" />
            Signed in {profile.lastSignInAt ? relativeTime(profile.lastSignInAt) : 'just now'}
          </li>
        </ul>
        {!profile.photoStorage && profile.role !== 'guest' ? (
          <p className="mt-3 text-sm text-muted">
            Photos need file storage. The owner can set it up under Settings, Storage.
          </p>
        ) : null}
      </div>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Remove your photo?">
        <p className="text-sm text-muted">The picture is deleted from storage.</p>
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setAsking(false)}>
            Cancel
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
            Remove photo
          </Button>
        </div>
      </Dialog>
    </section>
  );
}

/** Your own account, laid out like a social profile: cover, photo, then tabs. */
export function ProfilePage() {
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/profile') });
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('about');
  if (profile.isPending) return <CardSkeleton rows={4} />;
  if (profile.isError)
    return <ErrorBlock error={profile.error} onRetry={() => void profile.refetch()} />;
  const me = profile.data;
  // A guest has no password to change.
  const tabs = TABS.filter(([id]) => id !== 'password' || me.role !== 'guest');
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Header profile={me} />
      <div role="group" aria-label="Profile sections" className="seg flex gap-1">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className="min-h-11 flex-1 rounded-full text-sm font-bold text-muted"
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'about' ? (
        <dl className="space-y-4 rounded-3xl border border-line bg-surface p-5">
          {[
            ['Username', me.username],
            ['Role', `${ROLE_LABELS[me.role]}. An owner or admin can change it.`],
            ['Member since', absoluteTime(me.createdAt)],
            ['Last sign in', me.lastSignInAt ? absoluteTime(me.lastSignInAt) : 'Now'],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-0.5 break-words text-base text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : tab === 'password' ? (
        <SettingsPassword />
      ) : (
        <SettingsSecurity />
      )}
    </div>
  );
}
