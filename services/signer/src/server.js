// Signer Fastify server. Routes: /derive, /sign, /admin/reload, /health.
// Protected routes require a valid HMAC (preHandler). /health is open.
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { derive } from './derive.js';
import { signTx } from './sign.js';
import { TenantNotFoundError } from './vault/store.js';

export function buildServer({ store, verifyHmac, logger = true }) {
  const app = Fastify({
    logger,
    bodyLimit: 1024 * 1024,
    disableRequestLogging: false,
    // Tracing: accept X-Trace-Id from the api, otherwise generate one; log it as traceId.
    requestIdHeader: 'x-trace-id',
    requestIdLogLabel: 'traceId',
    genReqId: () => randomUUID(),
  });

  app.addHook('onRequest', (req, reply, done) => {
    reply.header('x-trace-id', req.id);
    done();
  });

  // The raw body is needed for the HMAC (the signature is computed over the exact byte body).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, raw, done) => {
    req.rawBody = raw;
    if (!raw || raw.length === 0) return done(null, {});
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  const requireHmac = async (req, reply) => {
    const res = verifyHmac({
      timestamp: req.headers['x-timestamp'],
      nonce: req.headers['x-nonce'],
      signature: req.headers['x-signature'],
      body: req.rawBody ?? '',
    });
    if (!res.ok) {
      req.log.warn({ reason: res.reason }, 'hmac rejected');
      reply.code(401).send({ error: 'unauthorized' });
      return reply; // stop processing
    }
  };

  app.post('/derive', { preHandler: requireHmac }, async (req, reply) => {
    const { tenantId, index } = req.body ?? {};
    if (typeof tenantId !== 'string' || !Number.isInteger(index) || index < 0) {
      return reply.code(400).send({ error: 'tenantId (string) and index (non-negative int) required' });
    }
    try {
      const { address, publicKey } = derive(store.get(tenantId), index);
      return { address, publicKey };
    } catch (err) {
      if (err instanceof TenantNotFoundError) return reply.code(404).send({ error: 'tenant not found' });
      throw err;
    }
  });

  app.post('/sign', { preHandler: requireHmac }, async (req, reply) => {
    const { tenantId, index, tx } = req.body ?? {};
    if (typeof tenantId !== 'string' || !Number.isInteger(index) || index < 0 || tx == null || typeof tx !== 'object') {
      return reply.code(400).send({ error: 'tenantId (string), index (non-negative int), tx (object) required' });
    }
    let derived;
    try {
      derived = derive(store.get(tenantId), index);
    } catch (err) {
      if (err instanceof TenantNotFoundError) return reply.code(404).send({ error: 'tenant not found' });
      throw err;
    }
    try {
      const { rawTransaction, txHash } = await signTx(derived.privateKey, tx);
      return { rawTransaction, txHash };
    } catch (err) {
      req.log.warn({ err: err.message }, 'sign failed');
      return reply.code(400).send({ error: 'invalid transaction' });
    } finally {
      // JS cannot reliably wipe an immutable string, but we drop the references immediately.
      derived.privateKey = null;
      derived = null;
    }
  });

  app.post('/admin/reload', { preHandler: requireHmac }, async (req) => {
    // TODO: a separate admin HMAC secret. For now — the shared HMAC.
    await store.load();
    req.log.info({ tenantsCount: store.size }, 'vault reloaded via /admin/reload');
    return { status: 'reloaded', tenantsCount: store.size };
  });

  app.get('/health', async () => ({
    status: 'ok',
    vaultLoaded: store.loaded,
    tenantsCount: store.size,
  }));

  return app;
}
