/**
 * Lightweight in-memory sliding-window rate limiter with standard RateLimit headers.
 * Keeps zero extra npm dependencies while protecting sensitive routes.
 */
export function createRateLimiter({ windowMs = 60_000, max = 60, keyPrefix = 'global', message = 'Too many requests. Please try again shortly.' } = {}) {
  const buckets = new Map();

  function cleanup(now) {
    if (buckets.size < 2000) return;
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    cleanup(now);
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const account = req.user?.id ? `:u${req.user.id}` : '';
    const key = `${keyPrefix}:${ip}${account}`;
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSec));
    if (entry.count > max) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ message });
    }
    return next();
  };
}
