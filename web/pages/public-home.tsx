import { useEffect } from 'react';
import { TAGLINE } from '@allov/shared';
import { Logo } from '../components/logo';

/** Where the browser first loaded. */
const loadedAt = window.location.pathname;

/**
 * The home page is served by the server, not by this app. Arriving at "/" from inside the app loads
 * it properly. A logo and tagline show only if the server has no home page of its own.
 */
export function PublicHomePage() {
  useEffect(() => {
    if (loadedAt !== '/') window.location.replace('/');
  }, []);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6">
      <Logo />
      <p className="text-sm text-muted">{TAGLINE}</p>
    </main>
  );
}
