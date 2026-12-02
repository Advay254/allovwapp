import { useState, type FormEvent } from 'react';
import type { ConfirmAction, ConfirmResult } from '@allov/shared';
import { ApiError, api } from '../lib/api';
import { Banner } from './banner';
import { Button } from './button';
import { Dialog } from './dialog';
import { TextField } from './field';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  action: ConfirmAction;
  targetId: string;
  confirmLabel: string;
  /** Runs the destructive request with the single use token. */
  run: (token: string) => Promise<unknown>;
}

/**
 * Destructive actions ask for the password again. The password is exchanged for a token that is
 * good for one action on one item for one minute, and is sent with the request.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  action,
  targetId,
  confirmLabel,
  run,
}: ConfirmDialogProps) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setPassword('');
    setError(null);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.post<ConfirmResult>('/auth/confirm', {
        password,
        action,
        targetId,
      });
      await run(token);
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} title={title}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <p className="text-sm text-muted">{description}</p>
        <TextField
          className="mt-4"
          label="Your password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          helper="Needed again because this cannot be undone."
        />
        <div aria-live="polite" className="mt-3">
          {error ? <Banner tone="danger" title={error} /> : null}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy} disabled={password === ''}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
