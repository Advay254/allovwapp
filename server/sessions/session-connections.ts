import type { ProviderConnection } from '../provider/provider-index.js';

/**
 * Where code outside the sessions folder finds a live socket. The worker registers its
 * supervisor here. In a process that does not run the worker there is none.
 */
type Source = (sessionId: string) => ProviderConnection | null;

let source: Source = () => null;

export function setConnectionSource(next: Source): void {
  source = next;
}

export function connectionOf(sessionId: string): ProviderConnection | null {
  return source(sessionId);
}
