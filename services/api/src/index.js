// api entry point: config → DB pool → signer client → server (+ /metrics on an internal port).
import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';
import { SignerClient } from './signer-client.js';
import { BroadcasterClient } from './broadcaster-client.js';
import { buildServer } from './server.js';
import { registry } from './metrics.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.mysql);
  const signerClient = new SignerClient({ baseUrl: config.signerUrl, secret: config.hmacSecret });
  const broadcasterClient = new BroadcasterClient({ baseUrl: config.broadcasterUrl, secret: config.broadcasterHmacSecret });
  const app = buildServer({
    pool,
    signerClient,
    broadcasterClient,
    config,
    logger: { level: config.logLevel, base: { service: 'api', pid: process.pid } },
  });

  // Separate /metrics server: listens on internal networks only (the port is NOT published).
  const metricsServer = createServer(async (req, res) => {
    if (req.url === '/metrics') {
      try {
        const body = await registry.metrics();
        res.writeHead(200, { 'content-type': registry.contentType });
        res.end(body);
      } catch {
        res.writeHead(500);
        res.end();
      }
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  const shutdown = async (signal) => {
    app.log.info({ signal }, 'shutting down');
    const forceTimer = setTimeout(() => {
      app.log.error('graceful shutdown timed out — forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();
    try {
      await app.close(); // stops accepting new requests, drains in-flight
      await new Promise((resolve) => metricsServer.close(() => resolve()));
      await pool.end();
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
  metricsServer.listen(config.metricsPort, '0.0.0.0', () =>
    app.log.info({ port: config.metricsPort }, 'metrics listening')
  );
  app.log.info({ port: config.port, signerUrl: config.signerUrl }, 'api listening');
}

main().catch((err) => {
  console.error('api failed to start:', err.message);
  process.exit(1);
});
