/** One run at a time for each key (a chat of a flow). Later work waits in order, up to a limit. */
export class ChainQueue {
  private readonly chains = new Map<string, { tail: Promise<void>; pending: number }>();

  constructor(private readonly maxPending: number) {}

  /** Returns false when the key already has too many waiting items, and the work was dropped. */
  add(key: string, work: () => Promise<void>, onError: (err: unknown) => void): boolean {
    const chain = this.chains.get(key) ?? { tail: Promise.resolve(), pending: 0 };
    if (chain.pending >= this.maxPending) return false;
    chain.pending += 1;
    chain.tail = chain.tail
      .then(work)
      .catch(onError)
      .finally(() => {
        chain.pending -= 1;
        if (chain.pending === 0) this.chains.delete(key);
      });
    this.chains.set(key, chain);
    return true;
  }
}
