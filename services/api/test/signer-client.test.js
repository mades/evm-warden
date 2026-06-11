import { describe, it, expect, vi, afterEach } from 'vitest';
import { SignerClient, SignerError } from '../src/signer-client.js';

afterEach(() => vi.unstubAllGlobals());

describe('SignerClient', () => {
  it('derive: signs HMAC headers and parses json', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      calls.push({ url, opts });
      return new Response(JSON.stringify({ address: '0xabc' }), { status: 200 });
    }));
    const c = new SignerClient({ baseUrl: 'http://signer:3000/', secret: 'shared' });
    const r = await c.derive('tenant_test', 0);

    expect(r.address).toBe('0xabc');
    expect(calls[0].url).toBe('http://signer:3000/derive');
    expect(calls[0].opts.body).toBe(JSON.stringify({ tenantId: 'tenant_test', index: 0 }));
    const h = calls[0].opts.headers;
    expect(h['X-Timestamp']).toMatch(/^\d+$/);
    expect(h['X-Nonce']).toMatch(/^[0-9a-f]{32}$/);
    expect(h['X-Signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does NOT retry on 4xx', async () => {
    const f = vi.fn(async () => new Response('{"error":"x"}', { status: 404 }));
    vi.stubGlobal('fetch', f);
    const c = new SignerClient({ baseUrl: 'http://s', secret: 's', retries: 2 });
    await expect(c.derive('t', 0)).rejects.toBeInstanceOf(SignerError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('retries on 5xx then throws', async () => {
    const f = vi.fn(async () => new Response('err', { status: 500 }));
    vi.stubGlobal('fetch', f);
    const c = new SignerClient({ baseUrl: 'http://s', secret: 's', retries: 2 });
    await expect(c.sign('t', 0, { chainId: 1 })).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it('retries on network error', async () => {
    const f = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    vi.stubGlobal('fetch', f);
    const c = new SignerClient({ baseUrl: 'http://s', secret: 's', retries: 1 });
    await expect(c.derive('t', 0)).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
