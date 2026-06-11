// Client api → broadcaster. HMAC (separate secret), timeout, retry on network/5xx.
import { createHmac, randomBytes } from 'node:crypto';
import { broadcasterDuration } from './metrics.js';

export class BroadcasterError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = 'BroadcasterError';
    this.status = status;
    this.detail = detail;
  }
}

export class BroadcasterClient {
  #baseUrl;
  #secret;
  #timeoutMs;
  #retries;

  constructor({ baseUrl, secret, timeoutMs = 12_000, retries = 1 }) {
    this.#baseUrl = baseUrl.replace(/\/$/, '');
    this.#secret = secret;
    this.#timeoutMs = timeoutMs;
    this.#retries = retries;
  }

  #headers(body, traceId) {
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString('hex');
    const sig = createHmac('sha256', this.#secret).update(`${ts}:${nonce}:${body}`).digest('hex');
    const h = { 'content-type': 'application/json', 'X-Timestamp': ts, 'X-Nonce': nonce, 'X-Signature': sig };
    if (traceId) h['X-Trace-Id'] = traceId;
    return h;
  }

  /** @returns {Promise<string>} txHash */
  async broadcast(chainId, rawTransaction, traceId) {
    const stop = broadcasterDuration.startTimer();
    const body = JSON.stringify({ chainId, rawTransaction });
    let lastErr;
    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      try {
        const res = await fetch(`${this.#baseUrl}/broadcast`, {
          method: 'POST',
          headers: this.#headers(body, traceId),
          body,
          signal: AbortSignal.timeout(this.#timeoutMs),
        });
        if (res.status >= 400 && res.status < 500) {
          const j = await res.json().catch(() => ({}));
          stop({ result: 'error' });
          throw new BroadcasterError(`broadcaster → ${res.status}`, res.status, j.detail ?? j.error);
        }
        if (!res.ok) {
          // 5xx: 502 (node rejected) we do NOT retry — it's a deterministic tx failure;
          // we retry only if the broadcaster itself is unreachable (no response — in the catch below).
          const j = await res.json().catch(() => ({}));
          stop({ result: 'error' });
          throw new BroadcasterError(`broadcaster → ${res.status}`, res.status, j.detail ?? j.error);
        }
        const j = await res.json();
        stop({ result: 'ok' });
        return j.txHash;
      } catch (err) {
        if (err instanceof BroadcasterError) throw err; // HTTP response received — do not retry
        lastErr = err; // network error/timeout — retry
      }
    }
    stop({ result: 'error' });
    throw lastErr;
  }
}
