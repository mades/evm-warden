// Signer entry point: load vault → start server → SIGHUP reload.
//
// Fail-fast on startup if:
//   - the master key is unavailable/invalid
//   - the HMAC secret is unavailable
//   - the vault file is present but won't decrypt (tamper / wrong key)
// A missing vault file is NOT fatal: we start with an empty store (vaultLoaded:false).
import { readFile } from 'node:fs/promises';
import { masterKeyFromHex } from './crypto/aes-gcm.js';
import { EncryptedFileStore } from './vault/encrypted-file.js';
import { makeHmacVerifier } from './auth.js';
import { buildServer } from './server.js';

const PORT = Number(process.env.PORT ?? 3000);
const VAULT_PATH = process.env.VAULT_PATH ?? '/var/vault/mnemonics.vault';
const MASTER_KEY_PATH = process.env.MASTER_KEY_PATH ?? '/run/secrets/vault_master_key';
const HMAC_SECRET_PATH = process.env.HMAC_SECRET_PATH ?? '/run/secrets/api_signer_hmac';

async function main() {
  const masterKey = masterKeyFromHex(await readFile(MASTER_KEY_PATH, 'utf8'));
  const hmacSecret = (await readFile(HMAC_SECRET_PATH, 'utf8')).trim();
  if (!hmacSecret) throw new Error('hmac secret file is empty');

  const store = new EncryptedFileStore({ vaultPath: VAULT_PATH, masterKey });
  await store.load(); // ENOENT → empty; bad tag → throw → exit

  const verifyHmac = makeHmacVerifier({ secret: hmacSecret });
  const app = buildServer({
    store,
    verifyHmac,
    logger: { level: process.env.LOG_LEVEL ?? 'info', base: { service: 'signer', pid: process.pid } },
  });

  if (store.loaded) {
    app.log.info({ tenantsCount: store.size }, 'vault loaded');
  } else {
    app.log.warn({ vaultPath: VAULT_PATH }, 'vault file not found — starting with empty store');
  }

  // Hot-reload the vault without restarting the container.
  process.on('SIGHUP', () => {
    store.load().then(
      () => app.log.info({ tenantsCount: store.size }, 'vault reloaded on SIGHUP'),
      (err) => app.log.error({ err: err.message }, 'SIGHUP reload failed — keeping previous snapshot')
    );
  });

  const shutdown = async (signal) => {
    app.log.info({ signal }, 'shutting down');
    // Force-exit if graceful close hangs (draining in-flight did not finish).
    const forceTimer = setTimeout(() => {
      app.log.error('graceful shutdown timed out — forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();
    try {
      await app.close(); // stops accepting new requests, drains in-flight
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      app.log.error({ err: err.message }, 'shutdown error');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  await app.listen({ host: '0.0.0.0', port: PORT });
  app.log.info({ port: PORT }, 'signer listening');
}

main().catch((err) => {
  // No secrets in logs — message only.
  console.error('signer failed to start:', err.message);
  process.exit(1);
});
