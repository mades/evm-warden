// JSON-RPC client to the node: eth_sendRawTransaction with retry + exponential backoff.
// fetchImpl is injected for tests.
export class RpcError extends Error {
  constructor(message, { code, retriable = false } = {}) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.retriable = retriable;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (attempt) => Math.min(2000, 100 * 2 ** (attempt - 1));

/**
 * @returns {Promise<string>} txHash
 * @throws {RpcError} on a node error (invalid tx/nonce/funds — not retried)
 */
export async function sendRawTransaction(
  rpcUrl,
  rawTransaction,
  { timeoutMs = 10_000, retries = 3, fetchImpl = fetch } = {}
) {
  const payload = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'eth_sendRawTransaction',
    params: [rawTransaction],
  });

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(backoff(attempt));
    try {
      const res = await fetchImpl(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        lastErr = new RpcError(`rpc http ${res.status}`, { retriable: res.status >= 500 });
        if (res.status >= 500) continue; // retry on 5xx
        throw lastErr;
      }
      const json = await res.json();
      if (json.error) {
        // JSON-RPC error (invalid tx / nonce / insufficient funds) — do not retry.
        throw new RpcError(json.error.message ?? 'rpc error', { code: json.error.code, retriable: false });
      }
      return json.result; // txHash
    } catch (err) {
      if (err instanceof RpcError && !err.retriable) throw err;
      lastErr = err; // network/timeout/5xx — retry
    }
  }
  throw lastErr;
}
