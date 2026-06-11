import { describe, it, expect, vi } from 'vitest';
import { sendRawTransaction, RpcError } from '../src/rpc-client.js';

const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj), { status });

describe('sendRawTransaction', () => {
  it('returns txHash on success and sends correct JSON-RPC', async () => {
    const fetchImpl = vi.fn(async () => jsonRes({ jsonrpc: '2.0', id: 1, result: '0xhash' }));
    const r = await sendRawTransaction('http://rpc', '0xabc', { fetchImpl });
    expect(r).toBe('0xhash');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.method).toBe('eth_sendRawTransaction');
    expect(body.params).toEqual(['0xabc']);
  });

  it('throws RpcError on JSON-RPC error and does NOT retry', async () => {
    const fetchImpl = vi.fn(async () => jsonRes({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'insufficient funds' } }));
    await expect(sendRawTransaction('http://rpc', '0xabc', { fetchImpl, retries: 3 }))
      .rejects.toMatchObject({ name: 'RpcError', code: -32000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries on 5xx then throws', async () => {
    const fetchImpl = vi.fn(async () => new Response('err', { status: 502 }));
    await expect(sendRawTransaction('http://rpc', '0xabc', { fetchImpl, retries: 2 })).rejects.toBeTruthy();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('retries on network error', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNRESET'); });
    await expect(sendRawTransaction('http://rpc', '0xabc', { fetchImpl, retries: 1 })).rejects.toBeTruthy();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
