import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { makeAuth } from './middleware/auth.js';
import { makeRateLimiter } from './middleware/rate-limit.js';
import { healthRoutes } from './routes/health.js';
import { addressRoutes } from './routes/addresses.js';
import { signRoutes } from './routes/sign.js';
import { httpRequests } from './metrics.js';

export function buildServer({ pool, signerClient, broadcasterClient, config, logger = true }) {
  const app = Fastify({
    logger,
    bodyLimit: config.maxTxDataBytes * 2 + 8192, // data in hex ~2x + overhead
    // Tracing: X-Trace-Id (incoming or generated), logged as traceId.
    requestIdHeader: 'x-trace-id',
    requestIdLogLabel: 'traceId',
    genReqId: () => randomUUID(),
  });

  app.addHook('onRequest', (req, reply, done) => {
    reply.header('x-trace-id', req.id);
    done();
  });

  // Metrics: counted by route template (not the concrete path) — low cardinality.
  app.addHook('onResponse', (req, reply, done) => {
    const route = req.routeOptions?.url ?? req.url;
    httpRequests.inc({ method: req.method, route, status: reply.statusCode });
    done();
  });

  // Order matters: auth sets req.apiKeyHash → rateLimit limits by it.
  const auth = makeAuth(pool, {
    cacheTtlMs: config.apiKeyCacheTtlMs,
    negTtlMs: config.apiKeyNegCacheTtlMs,
  });
  const rateLimit = makeRateLimiter({ perMin: config.rateLimitPerMin });
  const guard = [auth, rateLimit];

  healthRoutes(app, { pool, signerUrl: config.signerUrl });
  addressRoutes(app, { pool, signerClient, guard });
  signRoutes(app, { pool, signerClient, broadcasterClient, config, guard });

  app.setErrorHandler((err, req, reply) => {
    req.log.error({ err: err.message }, 'unhandled error');
    reply.code(err.statusCode ?? 500).send({ error: 'internal error' });
  });

  return app;
}
