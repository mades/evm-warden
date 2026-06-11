// Rate limiting per API key (fixed window). In-memory, no dependencies.
// Applied AFTER auth (needs req.apiKeyHash). 429 + Retry-After when exceeded.
// Note: per-instance. Multiple api replicas need a shared store (Redis) — deferred.
export function makeRateLimiter({ perMin = 120, windowMs = 60_000, maxKeys = 50_000 } = {}) {
  const buckets = new Map(); // apiKeyHash -> { count, resetAt }

  function sweep(now) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }

  return async function rateLimit(req, reply) {
    const key = req.apiKeyHash;
    if (!key) return; // authenticated only (auth already ran and didn't reject)

    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) {
      if (buckets.size > maxKeys) sweep(now); // bound memory growth
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;

    reply.header('X-RateLimit-Limit', String(perMin));
    reply.header('X-RateLimit-Remaining', String(Math.max(0, perMin - b.count)));
    reply.header('X-RateLimit-Reset', String(Math.ceil(b.resetAt / 1000)));

    if (b.count > perMin) {
      reply.header('Retry-After', String(Math.ceil((b.resetAt - now) / 1000)));
      reply.code(429).send({ error: 'rate limit exceeded' });
      return reply;
    }
  };
}
