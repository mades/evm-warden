// X-API-Key → tenant. sha256(key) → lookup in api_keys, cached for a TTL.
// We also cache NEGATIVE results (short TTL) — a flood of bad keys doesn't hit the DB.
// The cache is size-bounded (anti-DoS against many distinct keys).
import { hashApiKey, findTenantByApiKey } from '../db/api-keys.js';

export function makeAuth(pool, { cacheTtlMs = 60_000, negTtlMs = 10_000, maxEntries = 10_000 } = {}) {
  const cache = new Map(); // keyHash -> { tenantId: string|null, exp }

  function evictIfNeeded() {
    if (cache.size <= maxEntries) return;
    const now = Date.now();
    for (const [k, v] of cache) {
      if (v.exp <= now) cache.delete(k);
      if (cache.size <= maxEntries) return;
    }
    for (const k of cache.keys()) { // still too big → drop the oldest
      cache.delete(k);
      if (cache.size <= maxEntries) return;
    }
  }

  return async function authenticate(req, reply) {
    const rawKey = req.headers['x-api-key'];
    if (!rawKey || typeof rawKey !== 'string') {
      reply.code(401).send({ error: 'missing api key' });
      return reply;
    }
    const keyHash = hashApiKey(rawKey);
    const now = Date.now();

    let entry = cache.get(keyHash);
    if (!entry || entry.exp <= now) {
      const row = await findTenantByApiKey(pool, keyHash);
      entry = row
        ? { tenantId: row.tenantId, exp: now + cacheTtlMs }
        : { tenantId: null, exp: now + negTtlMs }; // negative cache
      cache.set(keyHash, entry);
      evictIfNeeded();
    }

    if (!entry.tenantId) {
      reply.code(401).send({ error: 'invalid api key' });
      return reply;
    }
    req.tenantId = entry.tenantId;
    req.apiKeyHash = keyHash;
  };
}
