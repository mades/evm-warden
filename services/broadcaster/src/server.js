// Broadcaster Fastify server. POST /broadcast (HMAC), GET /health.
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { sendRawTransaction } from './rpc-client.js';

export function buildServer({ verifyHmac, rpcUrls, rpcTimeoutMs = 10_000, logger = true }) {
  const app = Fastify({
    logger,
    bodyLimit: 1024 * 1024,
    requestIdHeader: 'x-trace-id',
    requestIdLogLabel: 'traceId',
    genReqId: () => randomUUID(),
  });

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

  app.addHook('onRequest', (req, reply, done) => {
    reply.header('x-trace-id', req.id);
    done();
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
      return reply;
    }
  };

  app.post('/broadcast', { preHandler: requireHmac }, async (req, reply) => {
    const { chainId, rawTransaction } = req.body ?? {};
    if (chainId === undefined || chainId === null || typeof rawTransaction !== 'string' || !/^0x[0-9a-fA-F]+$/.test(rawTransaction)) {
      return reply.code(400).send({ error: 'chainId and rawTransaction (0x-hex) required' });
    }
    const rpcUrl = rpcUrls.get(String(chainId));
    if (!rpcUrl) return reply.code(503).send({ error: `no RPC configured for chainId ${chainId}` });

    try {
      const txHash = await sendRawTransaction(rpcUrl, rawTransaction, { timeoutMs: rpcTimeoutMs });
      return { txHash };
    } catch (err) {
      // Node error (invalid tx / nonce / funds) or network → 502 with the node's message.
      req.log.warn({ err: err.message, code: err.code }, 'broadcast failed');
      return reply.code(502).send({ error: 'broadcast rejected', detail: err.message });
    }
  });

  app.get('/health', async () => ({ status: 'ok', chains: [...rpcUrls.keys()] }));

  return app;
}
