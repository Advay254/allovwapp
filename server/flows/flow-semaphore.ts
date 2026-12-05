/** Counts runs that are active and lets the rest wait in line, oldest first. */
export class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  async acquire(limit: number): Promise<void> {
    if (this.active < limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  release(limit: number): void {
    const next = this.waiting.shift();
    if (next && this.active <= limit) next();
    else this.active -= 1;
  }
  get count(): number {
    return this.active;
  }
}
