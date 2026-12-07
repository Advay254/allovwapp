import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Banner } from './banner';
import { Button } from './button';
import { TextField } from './field';
import { Logo } from './logo';
import { ApiError, api } from '../lib/api';

/** Shown instead of the app until a new member or a reset member chooses their own password. */
export function ForcePasswordChange({ username }: { username: string }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const change = useMutation({
    mutationFn: () => api.post('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['session'] }),
  });
  const mismatch = again.length > 0 && again !== next;
  const ready = current.length > 0 && next.length >= 12 && next === again;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) change.mutate();
  };
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-4">
      <Logo />
      <div className="rounded-lg border border-line bg-surface p-5 shadow-card sm:p-6">
        <h1 className="font-display text-xl font-semibold text-ink">Choose a new password</h1>
        <p className="mt-1 text-sm text-muted">
          Welcome, <span className="font-mono">{username}</span>. Replace the temporary password you
          were given with one only you know.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <TextField
            label="Temporary password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            value={next}
            helper="At least 12 characters."
            onChange={(e) => setNext(e.target.value)}
          />
          <TextField
            label="Type the new password again"
            type="password"
            autoComplete="new-password"
            value={again}
            error={mismatch ? 'The two passwords do not match.' : null}
            onChange={(e) => setAgain(e.target.value)}
          />
          <div aria-live="polite">
            {change.error instanceof ApiError ? (
              <Banner tone="danger" title={change.error.message} />
            ) : null}
          </div>
          <Button type="submit" loading={change.isPending} disabled={!ready}>
            Save password and continue
          </Button>
        </form>
      </div>
    </main>
  );
}
