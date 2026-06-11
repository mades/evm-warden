import { describe, it, expect, vi } from 'vitest';
import { makeAuth } from '../src/middleware/auth.js';
import { hashApiKey } from '../src/db/api-keys.js';

// Fake pool: keyHash -> tenantId. Mimics findTenantByApiKey.
function fakePool(map) {
  return {
    calls: 0,
    async query(_sql, params) {
      this.calls++;
      const tenantId = map.get(params[0]);
      return [tenantId ? [{ tenantId }] : []];
    },
  };
}

function fakeReply() {
  const r = { code: vi.fn(() => r), send: vi.fn(() => r) };
  return r;
}

describe('auth middleware', () => {
  it('401 when api key missing', async () => {
    const auth = makeAuth(fakePool(new Map()));
    const reply = fakeReply();
    await auth({ headers: {} }, reply);
    expect(reply.code).toHaveBeenCalledWith(401);
  });

  it('401 when api key invalid', async () => {
    const auth = makeAuth(fakePool(new Map()));
    const reply = fakeReply();
    await auth({ headers: { 'x-api-key': 'nope' } }, reply);
    expect(reply.code).toHaveBeenCalledWith(401);
  });

  it('sets tenantId + apiKeyHash and caches (2nd call no DB hit)', async () => {
    const key = 'evk_dev_aaaa';
    const pool = fakePool(new Map([[hashApiKey(key), 'tenant_a']]));
    const auth = makeAuth(pool, { cacheTtlMs: 60_000 });

    const req1 = { headers: { 'x-api-key': key } };
    await auth(req1, fakeReply());
    expect(req1.tenantId).toBe('tenant_a');
    expect(req1.apiKeyHash).toBe(hashApiKey(key));

    const req2 = { headers: { 'x-api-key': key } };
    await auth(req2, fakeReply());
    expect(req2.tenantId).toBe('tenant_a');
    expect(pool.calls).toBe(1); // second time from cache
  });
});
