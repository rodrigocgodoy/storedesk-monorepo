/**
 * Sliding-window counter in memory. Per process: with several API replicas the
 * effective ceiling is multiplied by the replica count (documented limit).
 */
export class SlidingWindow {
  private readonly hits = new Map<string, number[]>()

  constructor(private readonly windowMs = 60_000) {}

  /** Records a hit and returns true, or returns false when `limit` is reached. */
  take(key: string, limit: number, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(
      t => now - t < this.windowMs,
    )
    if (recent.length >= limit) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    if (this.hits.size > 5000) this.prune(now)
    return true
  }

  private prune(now: number) {
    for (const [key, times] of this.hits) {
      if (times.every(t => now - t >= this.windowMs)) this.hits.delete(key)
    }
  }
}
