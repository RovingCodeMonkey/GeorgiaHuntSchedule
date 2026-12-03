/**
 * Spaces calls per key (model) to respect a requests-per-minute budget.
 * Slots are reserved synchronously, so concurrent callers queue correctly.
 */
export class RateLimiter {
  private readonly nextSlotAt = new Map<string, number>();

  constructor(
    private readonly rpmByKey: Readonly<Record<string, number>>,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async acquire(key: string): Promise<void> {
    const rpm = this.rpmByKey[key];
    if (!rpm || rpm <= 0) return;
    const interval = 60_000 / rpm;
    const now = this.now();
    const slot = Math.max(now, this.nextSlotAt.get(key) ?? 0);
    this.nextSlotAt.set(key, slot + interval);
    if (slot > now) await this.sleep(slot - now);
  }
}
