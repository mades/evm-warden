import { describe, it, expect } from 'vitest';
import { makeHmacVerifier, signRequest } from '../src/auth.js';

const SECRET = 'shared-test-secret';

describe('makeHmacVerifier', () => {
  it('accepts a correctly signed request', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const body = JSON.stringify({ tenantId: 't', index: 0 });
    const h = signRequest(SECRET, body);
    const res = verify({
      timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], signature: h['X-Signature'], body,
    });
    expect(res.ok).toBe(true);
  });

  it('rejects wrong signature', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const body = '{}';
    const h = signRequest('other-secret', body);
    expect(verify({ timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], signature: h['X-Signature'], body }).ok).toBe(false);
  });

  it('rejects stale timestamp (> 30s)', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const body = '{}';
    const oldTs = Math.floor(Date.now() / 1000) - 60;
    const h = signRequest(SECRET, body, { timestamp: oldTs });
    const res = verify({ timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], signature: h['X-Signature'], body });
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/window/);
  });

  it('rejects replayed nonce', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const body = '{}';
    const h = signRequest(SECRET, body);
    const args = { timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], signature: h['X-Signature'], body };
    expect(verify(args).ok).toBe(true);
    const res = verify(args); // the same nonce a second time
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/replay/);
  });

  it('rejects missing headers', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    expect(verify({ body: '{}' }).ok).toBe(false);
  });
});
