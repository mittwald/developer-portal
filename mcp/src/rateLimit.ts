/**
 * Fixed-window rate limiter, keyed by client. Good enough to keep a single
 * client from burning through the embedding quota; it is per process and does
 * not coordinate between replicas.
 */
export class RateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private windowStart = Date.now();
  private counts = new Map<string, number>();

  constructor(limit: number, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Counts a request and returns whether it is within the limit */
  take(key: string): boolean {
    if (this.limit === 0) {
      return true;
    }

    const now = Date.now();
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.counts = new Map();
    }

    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count <= this.limit;
  }
}
