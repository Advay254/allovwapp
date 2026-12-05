export interface SessionStatusChange {
  workspaceId: string;
  sessionId: string;
  name: string;
  status: string;
  previousStatus: string;
  reason: string | null;
}

type Listener = (change: SessionStatusChange) => void;
const listeners = new Set<Listener>();

/** Lets other features hear about status changes without session-service knowing about them. */
export function onSessionStatusChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitSessionStatusChange(change: SessionStatusChange): void {
  for (const listener of listeners) {
    try {
      listener(change);
    } catch {
      /* A listener must never break a status change. */
    }
  }
}
