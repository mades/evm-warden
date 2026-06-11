// Client api → signer. Per request — HMAC (the same contract that
// signer/auth.js verifies): X-Timestamp / X-Nonce / X-Signature. timeout 5s, retry 2x
// only on network/5xx errors (NOT on 4xx).
import { createHmac, randomBytes } from 'node:crypto';
import { signerDuration } from './metrics.js';

export class SignerError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SignerError';
    this.status = status;
  }
}

export class SignerClient {
  #baseUrl;
  #secret;
  #timeoutMs;
  #retries;

  constructor({ baseUrl, secret, timeoutMs = 5000, retries = 2 }) {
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
    if (traceId) h['X-Trace-Id'] = traceId; // end-to-end trace api → signer
    return h;
  }

  async #post(path, payload, traceId) {
    const op = path.replace(/^\//, '');
    const stop = signerDuration.startTimer({ op });
    const body = JSON.stringify(payload);
    let lastErr;
    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      try {
        const res = await fetch(this.#baseUrl + path, {
          method: 'POST',
          headers: this.#headers(body, traceId), // fresh nonce/ts on each attempt
          body,
          signal: AbortSignal.timeout(this.#timeoutMs),
        });
        if (res.status >= 400 && res.status < 500) {
          throw new SignerError(`signer ${path} → ${res.status}`, res.status); // do not retry
        }
        if (!res.ok) {
          lastErr = new SignerError(`signer ${path} → ${res.status}`, res.status);
          continue; // 5xx — retry
        }
        const json = await res.json();
        stop({ result: 'ok' });
        return json;
      } catch (err) {
        if (err instanceof SignerError && err.status >= 400 && err.status < 500) {
          stop({ result: 'error' });
          throw err;
        }
        lastErr = err; // network error/timeout — retry
      }
    }
    stop({ result: 'error' });
    throw lastErr;
  }

  derive(tenantId, index, traceId) {
    return this.#post('/derive', { tenantId, index }, traceId);
  }

  sign(tenantId, index, tx, traceId) {
    return this.#post('/sign', { tenantId, index, tx }, traceId);
  }
}
