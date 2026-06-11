import { describe, it, expect } from 'vitest';
import { makeRateLimiter } from '../src/middleware/rate-limit.js';

function fakeReply() {
  const headers = {};
  const r = {
    statusCode: null,
    body: null,
    headers,
    header(k, v) { headers[k] = v; return r; },
    code(c) { r.statusCode = c; return r; },
    send(b) { r.body = b; return r; },
  };
  return r;
}

describe('rate limiter', () => {
  it('allows up to perMin, then 429 + Retry-After', async () => {
    const rl = makeRateLimiter({ perMin: 3 });
    const req = { apiKeyHash: 'k1' };
    for (let i = 0; i < 3; i++) {
      const reply = fakeReply();
      expect(await rl(req, reply)).toBeUndefined();
      expect(reply.statusCode).toBeNull();
    }
    const reply = fakeReply();
    await rl(req, reply);
    expect(reply.statusCode).toBe(429);
    expect(reply.headers['Retry-After']).toBeTruthy();
  });

  it('separate buckets per key', async () => {
    const rl = makeRateLimiter({ perMin: 1 });
    const a = fakeReply(); await rl({ apiKeyHash: 'a' }, a); expect(a.statusCode).toBeNull();
    const b = fakeReply(); await rl({ apiKeyHash: 'b' }, b); expect(b.statusCode).toBeNull();
    const a2 = fakeReply(); await rl({ apiKeyHash: 'a' }, a2); expect(a2.statusCode).toBe(429);
  });

  it('sets X-RateLimit headers', async () => {
    const rl = makeRateLimiter({ perMin: 10 });
    const reply = fakeReply();
    await rl({ apiKeyHash: 'k' }, reply);
    expect(reply.headers['X-RateLimit-Limit']).toBe('10');
    expect(reply.headers['X-RateLimit-Remaining']).toBe('9');
  });

  it('window resets after windowMs', async () => {
    const rl = makeRateLimiter({ perMin: 1, windowMs: 10 });
    const r1 = fakeReply(); await rl({ apiKeyHash: 'k' }, r1); expect(r1.statusCode).toBeNull();
    const r2 = fakeReply(); await rl({ apiKeyHash: 'k' }, r2); expect(r2.statusCode).toBe(429);
    await new Promise((r) => setTimeout(r, 15));
    const r3 = fakeReply(); await rl({ apiKeyHash: 'k' }, r3); expect(r3.statusCode).toBeNull();
  });

  it('no-op without apiKeyHash (unauthenticated)', async () => {
    const rl = makeRateLimiter({ perMin: 0 });
    const reply = fakeReply();
    expect(await rl({}, reply)).toBeUndefined();
    expect(reply.statusCode).toBeNull();
  });
});
