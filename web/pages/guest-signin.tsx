import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SessionResponse } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { TextField } from '../components/field';
import { Logo } from '../components/logo';
import { ApiError, api, setCsrfSecret } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { useDocumentTitle } from '../lib/use-title';

/** The guest link carries the code after the # sign, so it is never sent to the server in a URL. */
export function GuestSignInPage() {
  useDocumentTitle('Guest access');
  const { prefix } = runtimeConfig();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [fromLink] = useState(() => window.location.hash.replace(/^#/, '').trim());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(
    async (value: string) => {
      setBusy(true);
      setError(null);
      try {
        await api.post('/auth/guest', { code: value });
        const session = await api.get<SessionResponse>('/auth/session');
        setCsrfSecret(session.csrfSecret);
        queryClient.setQueryData(['session'], session);
        navigate(prefix, { replace: true });
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 429
            ? 'Too many attempts. Wait a while and try again.'
            : 'That code is not valid, or the access has ended.',
        );
      } finally {
        setBusy(false);
      }
    },
    [navigate, prefix, queryClient],
  );

  useEffect(() => {
    if (!fromLink) return;
    window.history.replaceState(null, '', window.location.pathname);
    void signIn(fromLink);
  }, [fromLink, signIn]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.trim()) void signIn(code.trim());
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <Logo />
      <form onSubmit={submit} className="space-y-4 rounded-lg border border-line bg-surface p-6">
        <h1 className="font-display text-xl font-extrabold text-ink">Guest access</h1>
        {error ? <Banner tone="danger" title={error} /> : null}
        <TextField
          label="Access code"
          helper="Use the code from your invite."
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <Button type="submit" loading={busy} disabled={!code.trim()}>
          View as guest
        </Button>
      </form>
    </main>
  );
}
