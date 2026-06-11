// env → broadcaster config. RPC_URLS — JSON mapping chainId→url.
import { z } from 'zod';
import { readFileSync } from 'node:fs';

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  HMAC_SECRET_PATH: z.string().default('/run/secrets/api_broadcaster_hmac'),
  RPC_URLS: z.string().default('{}'), // { "11155111": "https://...", ... }
  RPC_TIMEOUT_MS: z.coerce.number().default(10_000),
  LOG_LEVEL: z.string().default('info'),
});

export function loadConfig(env = process.env) {
  const e = Env.parse(env);
  const rawRpc = e.RPC_URLS && e.RPC_URLS.trim() ? e.RPC_URLS : '{}';
  let parsed;
  try {
    parsed = JSON.parse(rawRpc);
  } catch {
    throw new Error('RPC_URLS must be valid JSON object {chainId: url}');
  }
  const rpcUrls = new Map(Object.entries(parsed).map(([k, v]) => [String(k), String(v)]));
  return {
    port: e.PORT,
    hmacSecret: readFileSync(e.HMAC_SECRET_PATH, 'utf8').trim(),
    rpcUrls,
    rpcTimeoutMs: e.RPC_TIMEOUT_MS,
    logLevel: e.LOG_LEVEL,
  };
}
