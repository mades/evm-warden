// env → typed config. Secrets are read from files (Docker secrets), not from env.
import { z } from 'zod';
import { readFileSync } from 'node:fs';

const Env = z.object({
  PORT: z.coerce.number().default(8080),
  METRICS_PORT: z.coerce.number().default(9090),
  SIGNER_URL: z.string().default('http://signer:3000'),
  HMAC_SECRET_PATH: z.string().default('/run/secrets/api_signer_hmac'),
  BROADCASTER_URL: z.string().default('http://broadcaster:4000'),
  BROADCASTER_HMAC_SECRET_PATH: z.string().default('/run/secrets/api_broadcaster_hmac'),
  MYSQL_HOST: z.string().default('mysql'),
  MYSQL_PORT: z.coerce.number().default(3306),
  MYSQL_DATABASE: z.string().default('warden'),
  MYSQL_USER: z.string().default('warden'),
  MYSQL_PASSWORD_PATH: z.string().default('/run/secrets/mysql_password'),
  ALLOWED_CHAIN_IDS: z.string().default('1,11155111'),
  MAX_TX_DATA_BYTES: z.coerce.number().default(131072), // 128 KiB
  API_KEY_CACHE_TTL_MS: z.coerce.number().default(60_000),
  API_KEY_NEG_CACHE_TTL_MS: z.coerce.number().default(10_000),
  RATE_LIMIT_PER_MIN: z.coerce.number().default(120),
  NODE_ENV: z.string().default('production'),
  LOG_LEVEL: z.string().default('info'),
});

function readSecret(path) {
  return readFileSync(path, 'utf8').trim();
}

export function loadConfig(env = process.env) {
  const e = Env.parse(env);
  return {
    port: e.PORT,
    metricsPort: e.METRICS_PORT,
    signerUrl: e.SIGNER_URL,
    hmacSecret: readSecret(e.HMAC_SECRET_PATH),
    broadcasterUrl: e.BROADCASTER_URL,
    broadcasterHmacSecret: readSecret(e.BROADCASTER_HMAC_SECRET_PATH),
    mysql: {
      host: e.MYSQL_HOST,
      port: e.MYSQL_PORT,
      database: e.MYSQL_DATABASE,
      user: e.MYSQL_USER,
      password: readSecret(e.MYSQL_PASSWORD_PATH),
    },
    // chainId compared as strings → BigInt-safe for large L2 ids.
    allowedChainIds: new Set(
      e.ALLOWED_CHAIN_IDS.split(',').map((s) => s.trim()).filter(Boolean)
    ),
    maxTxDataBytes: e.MAX_TX_DATA_BYTES,
    apiKeyCacheTtlMs: e.API_KEY_CACHE_TTL_MS,
    apiKeyNegCacheTtlMs: e.API_KEY_NEG_CACHE_TTL_MS,
    rateLimitPerMin: e.RATE_LIMIT_PER_MIN,
    logLevel: e.LOG_LEVEL,
    nodeEnv: e.NODE_ENV,
  };
}
