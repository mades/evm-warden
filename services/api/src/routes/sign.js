import { signSchema, validateTxPolicy } from '../schemas/index.js';
import { SignerError } from '../signer-client.js';
import { BroadcasterError } from '../broadcaster-client.js';
import { signForTenant, AddressNotFoundError } from '../sign-flow.js';

export function signRoutes(app, { pool, signerClient, broadcasterClient, config, guard }) {
  // Preflight: schema + policy (chainId whitelist, data size). null → reply already sent.
  const prevalidate = (req, reply) => {
    const parsed = signSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid body' });
      return null;
    }
    const policy = validateTxPolicy(parsed.data.tx, config);
    if (!policy.ok) {
      reply.code(400).send({ error: policy.reason });
      return null;
    }
    return parsed.data;
  };

  const mapSignError = (err, req, reply) => {
    if (err instanceof AddressNotFoundError) return reply.code(404).send({ error: 'not found' });
    if (err instanceof SignerError && err.status === 400) return reply.code(400).send({ error: 'invalid transaction' });
    req.log.warn({ err: err.message }, 'sign failed');
    return reply.code(502).send({ error: 'signer unavailable' });
  };

  // Sign and return rawTransaction (the client broadcasts itself — the default path).
  app.post('/v1/sign', { preHandler: guard }, async (req, reply) => {
    const data = prevalidate(req, reply);
    if (!data) return reply;
    try {
      const { rawTransaction } = await signForTenant(
        { pool, signerClient },
        { tenantId: req.tenantId, apiKeyHash: req.apiKeyHash, address: data.address, tx: data.tx, traceId: req.id }
      );
      return { rawTransaction };
    } catch (err) {
      return mapSignError(err, req, reply);
    }
  });

  // Sign and submit to the network via the broadcaster, return txHash.
  app.post('/v1/sign-and-broadcast', { preHandler: guard }, async (req, reply) => {
    const data = prevalidate(req, reply);
    if (!data) return reply;

    let signed;
    try {
      signed = await signForTenant(
        { pool, signerClient },
        { tenantId: req.tenantId, apiKeyHash: req.apiKeyHash, address: data.address, tx: data.tx, traceId: req.id }
      );
    } catch (err) {
      return mapSignError(err, req, reply);
    }

    try {
      const txHash = await broadcasterClient.broadcast(
        BigInt(data.tx.chainId).toString(),
        signed.rawTransaction,
        req.id
      );
      return { txHash };
    } catch (err) {
      req.log.warn({ err: err.message, status: err.status, detail: err.detail }, 'broadcast failed');
      if (err instanceof BroadcasterError) {
        if (err.status === 503) return reply.code(503).send({ error: 'chain not configured for broadcast' });
        return reply.code(502).send({ error: 'broadcast rejected', detail: err.detail });
      }
      return reply.code(502).send({ error: 'broadcaster unavailable' });
    }
  });
}
