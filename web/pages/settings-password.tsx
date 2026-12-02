import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { TextField } from '../components/field';
import { ApiError, api } from '../lib/api';

export function SettingsPassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const change = useMutation({
    mutationFn: () => api.post('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
    },
  });
  const tooShort = next.length > 0 && next.length < 12;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (current && next.length >= 12) change.mutate();
  };
  return (
    <Card
      title="Password"
      description="Changing it signs out your other browsers. A password set in the environment is applied again only when that value itself changes."
    >
      <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
        <TextField
          label="Current password"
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
          onChange={(e) => setNext(e.target.value)}
          helper="At least 12 characters."
          error={tooShort ? 'Use at least 12 characters.' : null}
        />
        <div aria-live="polite">
          {change.error instanceof ApiError ? (
            <Banner tone="danger" title={change.error.message} />
          ) : null}
          {change.isSuccess ? <Banner tone="success" title="Password changed" /> : null}
        </div>
        <Button type="submit" loading={change.isPending} disabled={!current || next.length < 12}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
