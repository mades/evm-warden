// HMAC verification for api → broadcaster requests (the same contract as api↔signer):
//   X-Timestamp / X-Nonce / X-Signature = hex(hmac_sha256(secret, `${ts}:${nonce}:${body}`))
// 30s window, anti-replay (LRU nonce 60s), timingSafeEqual. Separate secret.
import { createHmac, timingSafeEqual } from 'node:crypto';

export function makeHmacVerifier({ secret, windowMs = 30_000, nonceTtlMs = 60_000 } = {}) {
  if (!secret) throw new Error('hmac secret required');
  const seen = new Map();

  function prune(now) {
    for (const [nonce, exp] of seen) if (exp <= now) seen.delete(nonce);
  }

  return function verify({ timestamp, nonce, signature, body }) {
    if (!timestamp || !nonce || !signature) return { ok: false, reason: 'missing auth headers' };
    const tsSec = Number(timestamp);
    if (!Number.isFinite(tsSec)) return { ok: false, reason: 'bad timestamp' };

    const now = Date.now();
    if (Math.abs(now - tsSec * 1000) > windowMs) return { ok: false, reason: 'timestamp outside window' };

    const expected = createHmac('sha256', secret).update(`${timestamp}:${nonce}:${body ?? ''}`).digest();
    let provided;
    try {
      provided = Buffer.from(String(signature), 'hex');
    } catch {
      return { ok: false, reason: 'bad signature encoding' };
    }
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      return { ok: false, reason: 'signature mismatch' };
    }

    prune(now);
    if (seen.has(nonce)) return { ok: false, reason: 'nonce replay' };
    seen.set(nonce, now + nonceTtlMs);
    return { ok: true };
  };
}
