// Broadcaster entry point: config → server → graceful shutdown.
import { loadConfig } from './config.js';
import { makeHmacVerifier } from './auth.js';
import { buildServer } from './server.js';

async function main() {
  const config = loadConfig();
  const verifyHmac = makeHmacVerifier({ secret: config.hmacSecret });
  const app = buildServer({
    verifyHmac,
    rpcUrls: config.rpcUrls,
    rpcTimeoutMs: config.rpcTimeoutMs,
    logger: { level: config.logLevel, base: { service: 'broadcaster', pid: process.pid } },
  });

  app.log.info({ chains: [...config.rpcUrls.keys()] }, 'broadcaster configured');

  const shutdown = async (signal) => {
    app.log.info({ signal }, 'shutting down');
    const forceTimer = setTimeout(() => {
      app.log.error('graceful shutdown timed out — forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();
    try {
      await app.close();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      app.log.error({ err: err.message }, 'shutdown error');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  await app.listen({ host: '0.0.0.0', port: config.port });
  app.log.info({ port: config.port }, 'broadcaster listening');
}

main().catch((err) => {
  console.error('broadcaster failed to start:', err.message);
  process.exit(1);
});
