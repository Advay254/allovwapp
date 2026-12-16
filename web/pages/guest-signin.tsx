import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SessionResponse } from '@allov/shared';
import { Banner } from '../components/banner';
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = window.location.hash.replace(/^#/, '').trim();
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) {
      setError('This link has no access code. Ask for a new one.');
      return;
    }
    void (async () => {
      try {
        await api.post('/auth/guest', { code });
        const session = await api.get<SessionResponse>('/auth/session');
        setCsrfSecret(session.csrfSecret);
        queryClient.setQueryData(['session'], session);
        navigate(prefix, { replace: true });
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 429
            ? 'Too many attempts. Wait a while and try again.'
            : 'This link is not valid, or the access has ended.',
        );
      }
    })();
  }, [navigate, prefix, queryClient]);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <Logo />
      {error ? (
        <Banner tone="danger" title="Could not sign in">
          {error}
        </Banner>
      ) : (
        <p className="text-base text-ink">Signing you in as a guest…</p>
      )}
    </main>
  );
}
