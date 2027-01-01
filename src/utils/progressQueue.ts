type Write = (current: () => boolean) => Promise<'saved' | 'retry' | 'conflict'>;
interface Slot {
  pending?: Write;
  timer?: ReturnType<typeof setTimeout>;
  running?: boolean;
  failures: number;
}

/** One transaction per comic at a time. A newer position replaces only unsent work. */
export class ProgressQueue {
  private slots = new Map<string, Slot>();

  reset() {
    for (const slot of this.slots.values()) clearTimeout(slot.timer);
    this.slots.clear();
  }

  flush() {
    for (const [slug, slot] of this.slots) void this.send(slug, slot);
  }

  enqueue(slug: string, write: Write, immediate: boolean) {
    const slot: Slot = this.slots.get(slug) ?? { failures: 0 };
    this.slots.set(slug, slot);
    clearTimeout(slot.timer);
    slot.pending = write;
    if (immediate) void this.send(slug, slot);
    else slot.timer = setTimeout(() => void this.send(slug, slot), 3000);
  }

  private async send(slug: string, slot: Slot) {
    const current = () => this.slots.get(slug) === slot;
    if (!current() || slot.running || !slot.pending) return;
    clearTimeout(slot.timer);
    const write = slot.pending;
    slot.pending = undefined;
    slot.running = true;
    const status = await write(current).catch(() => 'retry');
    if (!current()) return;
    slot.running = false;
    if (status === 'retry') {
      slot.pending ??= write;
      clearTimeout(slot.timer);
      const delay = Math.min(60000, 3000 * 2 ** slot.failures++);
      slot.timer = setTimeout(() => void this.send(slug, slot), delay);
    } else if (status === 'conflict' || !slot.pending) {
      clearTimeout(slot.timer);
      this.slots.delete(slug);
    } else {
      slot.failures = 0;
      void this.send(slug, slot);
    }
  }
}
