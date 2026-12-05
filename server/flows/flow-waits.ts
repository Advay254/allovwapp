/**
 * Runs that wait for the next message from a chat. The wait lives in memory of the process that
 * holds the session, which is also the process that receives the message.
 */
interface Waiter {
  runId: string;
  flowId: string;
  resolve: (reply: { text: string; messageId: string } | null) => void;
}

export class WaitRegistry {
  private readonly byChat = new Map<string, Waiter[]>();

  private key(sessionId: string, chatId: string): string {
    return `${sessionId}|${chatId}`;
  }

  wait(
    runId: string,
    flowId: string,
    sessionId: string,
    chatId: string,
    ms: number,
    signal: AbortSignal,
  ): Promise<{ text: string; messageId: string } | null> {
    return new Promise((resolve, reject) => {
      const key = this.key(sessionId, chatId);
      const finish = (reply: { text: string; messageId: string } | null): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        this.remove(key, runId);
        resolve(reply);
      };
      const timer = setTimeout(() => finish(null), ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        this.remove(key, runId);
        reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.byChat.set(key, [...(this.byChat.get(key) ?? []), { runId, flowId, resolve: finish }]);
    });
  }

  private remove(key: string, runId: string): void {
    const rest = (this.byChat.get(key) ?? []).filter((w) => w.runId !== runId);
    if (rest.length) this.byChat.set(key, rest);
    else this.byChat.delete(key);
  }

  /** Hands a message to the oldest waiter of the chat. Returns the flow it belongs to, if any. */
  deliver(
    sessionId: string,
    chatId: string,
    reply: { text: string; messageId: string },
  ): string | null {
    const waiter = this.byChat.get(this.key(sessionId, chatId))?.[0];
    if (!waiter) return null;
    waiter.resolve(reply);
    return waiter.flowId;
  }

  has(sessionId: string, chatId: string): boolean {
    return (this.byChat.get(this.key(sessionId, chatId))?.length ?? 0) > 0;
  }

  size(): number {
    let n = 0;
    for (const list of this.byChat.values()) n += list.length;
    return n;
  }
}
