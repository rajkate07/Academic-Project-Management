class SlidingWindowRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  checkAndRecord(key, maxAttempts, windowSeconds) {
    const now = Date.now();
    const cutoff = now - windowSeconds * 1000;
    const bucket = this.buckets.get(key) || [];
    while (bucket.length > 0 && bucket[0] <= cutoff) {
      bucket.shift();
    }
    if (bucket.length >= maxAttempts) {
      const retryAfter = Math.max(
        1,
        Math.ceil((bucket[0] + windowSeconds * 1000 - now) / 1000)
      );
      this.buckets.set(key, bucket);
      return { allowed: false, retryAfter };
    }
    bucket.push(now);
    this.buckets.set(key, bucket);
    return { allowed: true, retryAfter: 0 };
  }

  reset(key) {
    this.buckets.delete(key);
  }

  clearAll() {
    this.buckets.clear();
  }
}

export const rateLimiter = new SlidingWindowRateLimiter();
