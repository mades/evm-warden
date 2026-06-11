import { describe, it, expect } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { makeHmacVerifier } from '../src/auth.js';

const SECRET = 'broadcaster-test-secret';

function sign(secret, body, { ts = Math.floor(Date.now() / 1000), nonce = randomBytes(8).toString('hex') } = {}) {
  const signature = createHmac('sha256', secret).update(`${ts}:${nonce}:${body}`).digest('hex');
  return { timestamp: String(ts), nonce, signature, body };
}

describe('broadcaster HMAC verify', () => {
  it('accepts a valid request', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    expect(verify(sign(SECRET, '{}')).ok).toBe(true);
  });

  it('rejects wrong secret', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    expect(verify(sign('other', '{}')).ok).toBe(false);
  });

  it('rejects stale timestamp', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const res = verify(sign(SECRET, '{}', { ts: Math.floor(Date.now() / 1000) - 60 }));
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/window/);
  });

  it('rejects replayed nonce', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    const args = sign(SECRET, '{}');
    expect(verify(args).ok).toBe(true);
    expect(verify(args).ok).toBe(false);
  });

  it('rejects missing headers', () => {
    const verify = makeHmacVerifier({ secret: SECRET });
    expect(verify({ body: '{}' }).ok).toBe(false);
  });
});
