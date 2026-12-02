import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { API_PREFIX } from '@allov/shared';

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
  session: ['gw-sessions', 'gw-session', 'overview'],
};

const TYPING_MS = 6000;

function connect(queryClient: QueryClient): () => void {
  if (typeof EventSource === 'undefined') return () => undefined;
  const source = new EventSource(`${API_PREFIX}/events`, { withCredentials: true });
  source.onopen = () => set({ ...state, connected: true });
  source.onerror = () => set({ ...state, connected: false });
  for (const type of Object.keys(REFRESH)) {
    source.addEventListener(type, () => {
      for (const key of REFRESH[type] ?? [])
        void queryClient.invalidateQueries({ queryKey: [key] });
    });
  }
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
  return () => source.close();
}

/** Mounted once, by the shell. */
export function useLiveStream(): void {
  const queryClient = useQueryClient();
  useEffect(() => connect(queryClient), [queryClient]);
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
