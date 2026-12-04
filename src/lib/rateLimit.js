import { DomainError } from '../domain/errors.js';

// Fixed-window in-memory rate limiter keyed by client IP.
export function createRateLimiter({ maxRequests = 20, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();

  return function checkLimit(key) {
    const current = now();
    const bucket = buckets.get(key);
    if (!bucket || current >= bucket.resetAt) {
      buckets.set(key, { count: 1, resetAt: current + windowMs });
      return;
    }
    if (bucket.count >= maxRequests) {
      throw new DomainError('RATE_LIMITED', 'Too many requests. Please try again later.');
    }
    bucket.count += 1;
  };
}
