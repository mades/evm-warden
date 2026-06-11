import { describe, it, expect, vi, afterEach } from 'vitest';
import { BroadcasterClient, BroadcasterError } from '../src/broadcaster-client.js';

afterEach(() => vi.unstubAllGlobals());

describe('BroadcasterClient', () => {
  it('broadcast: signs HMAC, returns txHash', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      calls.push({ url, opts });
      return new Response(JSON.stringify({ txHash: '0xfeed' }), { status: 200 });
    }));
    const c = new BroadcasterClient({ baseUrl: 'http://broadcaster:4000', secret: 's' });
    const r = await c.broadcast('11155111', '0x02abc', 'trace-1');
    expect(r).toBe('0xfeed');
    expect(calls[0].url).toBe('http://broadcaster:4000/broadcast');
    expect(calls[0].opts.body).toBe(JSON.stringify({ chainId: '11155111', rawTransaction: '0x02abc' }));
    expect(calls[0].opts.headers['X-Signature']).toMatch(/^[0-9a-f]{64}$/);
    expect(calls[0].opts.headers['X-Trace-Id']).toBe('trace-1');
  });

  it('503 → BroadcasterError(status=503), no retry', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: 'no RPC' }), { status: 503 }));
    vi.stubGlobal('fetch', f);
    const c = new BroadcasterClient({ baseUrl: 'http://b', secret: 's', retries: 2 });
    await expect(c.broadcast('1', '0xabc')).rejects.toMatchObject({ name: 'BroadcasterError', status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('502 (node rejected) surfaces detail, no retry', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: 'broadcast rejected', detail: 'insufficient funds' }), { status: 502 }));
    vi.stubGlobal('fetch', f);
    const c = new BroadcasterClient({ baseUrl: 'http://b', secret: 's', retries: 2 });
    await expect(c.broadcast('1', '0xabc')).rejects.toMatchObject({ status: 502, detail: 'insufficient funds' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('retries on network error', async () => {
    const f = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    vi.stubGlobal('fetch', f);
    const c = new BroadcasterClient({ baseUrl: 'http://b', secret: 's', retries: 1 });
    await expect(c.broadcast('1', '0xabc')).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
