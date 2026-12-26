/**
 * Limits how much heavy work the whole server does at once, and each user to one piece of it, so
 * that nobody can take every place. Others wait their turn for a short while.
 */
export class WorkSlots {
  private readonly active = new Set<string>();
  private waiting: Array<{ user: string; start: () => void }> = [];

  constructor(
    private readonly max: number,
    private readonly waitMs: number,
    private readonly maxWaiting = 20
  ) {}

  /** Resolves to a function that gives the place back, or to null when none came free in time. */
  take(user: string): Promise<(() => void) | null> {
    if (this.waiting.length >= this.maxWaiting) return Promise.resolve(null);
    return new Promise((resolve) => {
      const entry = {
        user,
        start: () => {
          clearTimeout(timer);
          this.leaveQueue(entry);
          this.active.add(user);
          resolve(() => {
            this.active.delete(user);
            this.startNext();
          });
        },
      };
      const timer = setTimeout(() => {
        this.leaveQueue(entry);
        resolve(null);
      }, this.waitMs);
      this.waiting.push(entry);
      this.startNext();
    });
  }

  private leaveQueue(entry: { start: () => void }): void {
    this.waiting = this.waiting.filter((other) => other !== entry);
  }

  private startNext(): void {
    for (const entry of [...this.waiting]) {
      if (this.active.size >= this.max) return;
      if (!this.active.has(entry.user)) entry.start();
    }
  }
}
