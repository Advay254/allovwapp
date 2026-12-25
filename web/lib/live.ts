import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { API_PREFIX } from '@allov/shared';
import { isGuestPath } from './config';

/**
 * One live stream (Server Sent Events) per signed in tab. It only carries small notices. Each
 * notice refreshes the queries that show that data. If the stream drops, lists poll slowly until
 * it is back, so the pages still work.
 */

interface LiveState {
  connected: boolean;
  typing: Record<string, number>;
}

let state: LiveState = { connected: false, typing: {} };
const listeners = new Set<() => void>();

function set(next: LiveState): void {
  state = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const REFRESH: Record<string, string[]> = {
  message: ['chats', 'thread', 'messages', 'overview'],
  chat: ['chats', 'thread'],
  status: ['statuses'],
  view_once: ['view-once'],
  session: ['gw-sessions', 'gw-session', 'overview'],
  flow: ['flows', 'flow-executions'],
};

export interface FlowStepNotice {
  flowId: string;
  runId: string;
  mode: string;
  event?: {
    nodeId: string;
    state: string;
    attempt?: number;
    of?: number;
    nextInMs?: number;
    untilMs?: number;
    message?: string;
  };
  finished?: string;
}
const flowListeners = new Set<(notice: FlowStepNotice) => void>();

/** Step by step notices of a run, sent only while an editor says it is watching that flow. */
export function onFlowNotice(listener: (notice: FlowStepNotice) => void): () => void {
  flowListeners.add(listener);
  return () => flowListeners.delete(listener);
}

const TYPING_MS = 6000;

const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 30_000;

function connect(queryClient: QueryClient): () => void {
  if (typeof EventSource === 'undefined') return () => undefined;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let delay = RETRY_MIN_MS;
  let lostAt: number | null = null;
  let stopped = false;

  const open = (): void => {
    if (stopped) return;
    source = new EventSource(`${API_PREFIX}/events`, { withCredentials: true });
    const current = source;
    current.onopen = () => {
      delay = RETRY_MIN_MS;
      set({ ...state, connected: true });
      // Anything that happened while the stream was down is read again.
      if (lostAt !== null) {
        lostAt = null;
        for (const key of Object.values(REFRESH).flat())
          void queryClient.invalidateQueries({ queryKey: [key] });
      }
    };
    current.onerror = () => {
      set({ ...state, connected: false });
      lostAt ??= Date.now();
      // The browser retries on its own after a network drop. After a refusal (sign in expired,
      // too many streams) it gives up for good, so the connection is opened again here.
      if (current.readyState === EventSource.CLOSED && !stopped) {
        current.close();
        retryTimer = setTimeout(open, delay);
        delay = Math.min(delay * 2, RETRY_MAX_MS);
      }
    };
    attach(current);
  };

  const attach = (source: EventSource): void => {
    for (const type of Object.keys(REFRESH)) {
      source.addEventListener(type, () => {
        for (const key of REFRESH[type] ?? [])
          void queryClient.invalidateQueries({ queryKey: [key] });
      });
    }
    source.addEventListener('flow', (event) => {
      try {
        const notice = JSON.parse((event as MessageEvent<string>).data) as FlowStepNotice;
        for (const listener of flowListeners) listener(notice);
      } catch {
        /* A notice that is not valid JSON is ignored. */
      }
    });
    source.addEventListener('presence', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent<string>).data) as {
          sessionId: string;
          chatId: string;
          state: string;
        };
        const key = `${data.sessionId}|${data.chatId}`;
        const typing = { ...state.typing };
        if (data.state === 'composing' || data.state === 'recording')
          typing[key] = Date.now() + TYPING_MS;
        else delete typing[key];
        set({ ...state, typing });
        setTimeout(() => {
          if ((state.typing[key] ?? 0) > Date.now()) return;
          const rest = { ...state.typing };
          delete rest[key];
          set({ ...state, typing: rest });
        }, TYPING_MS + 100);
      } catch {
        /* A notice that is not valid JSON is ignored. */
      }
    });
  };
  open();
  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    source?.close();
  };
}

/** Mounted once, by the shell. */
export function useLiveStream(): void {
  const queryClient = useQueryClient();
  // Guests have no live stream. Their pages refresh on a timer instead.
  useEffect(() => (isGuestPath() ? undefined : connect(queryClient)), [queryClient]);
}

/** False while the live stream is down. Lists use it to fall back to slow polling. */
export function useLiveConnected(): boolean {
  return useSyncExternalStore(subscribe, () => state.connected);
}

/** True while the other person in this chat is typing or recording. */
export function useTyping(sessionId: string, chatId: string): boolean {
  const until = useSyncExternalStore(subscribe, () => state.typing[`${sessionId}|${chatId}`] ?? 0);
  return until > Date.now();
}
