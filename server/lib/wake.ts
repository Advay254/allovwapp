import { EventEmitter } from 'node:events';

export type WakeTarget = 'sessions' | 'messages' | 'webhooks' | 'flows';

const emitter = new EventEmitter();
emitter.setMaxListeners(20);

/**
 * In one process the API tells the worker loops to run now instead of waiting for their next
 * poll. When the API and the worker run as separate processes nothing listens here, and the
 * loops simply poll (sessions every 2 seconds).
 */
export function wake(target: WakeTarget): void {
  emitter.emit(target);
}

export function onWake(target: WakeTarget, listener: () => void): () => void {
  emitter.on(target, listener);
  return () => emitter.off(target, listener);
}
