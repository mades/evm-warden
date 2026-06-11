// HMAC authentication for api → signer requests (ADR-006 / security).
//
// Headers:
//   X-Timestamp: <unix seconds>
//   X-Nonce:     <random hex>
//   X-Signature: hex(hmac_sha256(secret, `${timestamp}:${nonce}:${body}`))
//
// Protection: ±30s time window, an LRU cache of nonces for 60s (anti-replay),
// signature comparison via timingSafeEqual.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

/**
 * @param {object} opts
 * @param {string} opts.secret shared secret (the same string the api uses)
 * @param {number} [opts.windowMs=30000] allowed time drift
 * @param {number} [opts.nonceTtlMs=60000] how long we remember a nonce
 */
export function makeHmacVerifier({ secret, windowMs = 30_000, nonceTtlMs = 60_000 } = {}) {
  if (!secret) throw new Error('hmac secret required');
  const seen = new Map(); // nonce -> expiresAt(ms)

  function prune(now) {
    for (const [nonce, exp] of seen) {
      if (exp <= now) seen.delete(nonce);
    }
  }

  /**
   * @returns {{ok: true} | {ok: false, reason: string}}
   */
  return function verify({ timestamp, nonce, signature, body }) {
    if (!timestamp || !nonce || !signature) {
      return { ok: false, reason: 'missing auth headers' };
    }
    const tsSec = Number(timestamp);
    if (!Number.isFinite(tsSec)) return { ok: false, reason: 'bad timestamp' };

    const now = Date.now();
    if (Math.abs(now - tsSec * 1000) > windowMs) {
      return { ok: false, reason: 'timestamp outside window' };
    }

    const expected = createHmac('sha256', secret)
      .update(`${timestamp}:${nonce}:${body ?? ''}`)
      .digest();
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

/**
 * Client helper (api / tests / dev scripts): build the signed headers.
 * @returns {{ 'X-Timestamp': string, 'X-Nonce': string, 'X-Signature': string }}
 */
export function signRequest(secret, body, { nonce, timestamp } = {}) {
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  const n = nonce ?? randomNonce();
  const sig = createHmac('sha256', secret).update(`${ts}:${n}:${body ?? ''}`).digest('hex');
  return { 'X-Timestamp': ts, 'X-Nonce': n, 'X-Signature': sig };
}

function randomNonce() {
  return randomBytes(16).toString('hex');
}
