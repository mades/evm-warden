import { describe, it, expect, beforeAll, afterAll, vi, afterEach } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { makeHmacVerifier } from '../src/auth.js';
import { buildServer } from '../src/server.js';

const SECRET = 'srv-broadcaster-secret';
const rpcUrls = new Map([['11155111', 'http://rpc.test']]);

let app;
beforeAll(async () => {
  app = buildServer({ verifyHmac: makeHmacVerifier({ secret: SECRET }), rpcUrls, logger: false });
  await app.ready();
});
afterAll(async () => app.close());
afterEach(() => vi.unstubAllGlobals());

function signed(payloadObj, { secret = SECRET } = {}) {
  const body = JSON.stringify(payloadObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(8).toString('hex');
  const sig = createHmac('sha256', secret).update(`${ts}:${nonce}:${body}`).digest('hex');
  return {
    method: 'POST', url: '/broadcast', payload: body,
    headers: { 'content-type': 'application/json', 'X-Timestamp': ts, 'X-Nonce': nonce, 'X-Signature': sig },
  };
}

describe('broadcaster HTTP', () => {
  it('POST /broadcast without HMAC → 401', async () => {
    const res = await app.inject({
      method: 'POST', url: '/broadcast',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ chainId: 11155111, rawTransaction: '0xabc' }),
    });
    expect(res.statusCode).toBe(401);
  });

  it('unconfigured chain → 503', async () => {
    const res = await app.inject(signed({ chainId: 999, rawTransaction: '0xabc' }));
    expect(res.statusCode).toBe(503);
  });

  it('configured chain → 200 {txHash} (mock RPC)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0xdeadbeef' }), { status: 200 })));
    const res = await app.inject(signed({ chainId: 11155111, rawTransaction: '0x02abcabc' }));
    expect(res.statusCode).toBe(200);
    expect(res.json().txHash).toBe('0xdeadbeef');
  });

  it('RPC rejects tx → 502 with detail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'insufficient funds' } }), { status: 200 })));
    const res = await app.inject(signed({ chainId: 11155111, rawTransaction: '0x02abcabc' }));
    expect(res.statusCode).toBe(502);
    expect(res.json().detail).toMatch(/insufficient funds/);
  });

  it('bad body → 400', async () => {
    const res = await app.inject(signed({ chainId: 11155111, rawTransaction: 'not-hex' }));
    expect(res.statusCode).toBe(400);
  });

  it('GET /health lists configured chains', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toMatchObject({ status: 'ok', chains: ['11155111'] });
  });
});
