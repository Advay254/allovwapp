import type { AppContext } from '../lib/context.js';
import { addRetryCounts } from '../sessions/session-service.js';

/** Counts message retries per session and writes them to the database every 30 seconds. */
export class RetryCounter {
  private readonly counts = new Map<string, { answered: number; unanswered: number }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly ctx: AppContext) {}

  count(sessionId: string, answered: boolean): void {
    const entry = this.counts.get(sessionId) ?? { answered: 0, unanswered: 0 };
    if (answered) entry.answered += 1;
    else entry.unanswered += 1;
    this.counts.set(sessionId, entry);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, 30_000);
    this.timer.unref();
  }

  async flush(): Promise<void> {
    const batch = [...this.counts.entries()];
    this.counts.clear();
    for (const [id, counts] of batch) {
      await addRetryCounts(this.ctx.database.db, id, counts).catch(() => undefined);
    }
  }
}
