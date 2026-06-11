import { createAddress, findAddress } from '../db/addresses.js';
import { createAddressSchema } from '../schemas/index.js';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function addressRoutes(app, { pool, signerClient, guard }) {
  // Allocate a new address for the tenant (by their API key).
  app.post('/v1/addresses', { preHandler: guard }, async (req, reply) => {
    const parsed = createAddressSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body' });
    const { address, index } = await createAddress(
      pool, signerClient, req.tenantId, parsed.data.label, req.id
    );
    return reply.code(201).send({ address, index });
  });

  // Get an address — only if it belongs to the requesting tenant.
  app.get('/v1/addresses/:address', { preHandler: guard }, async (req, reply) => {
    const { address } = req.params;
    if (!ADDRESS_RE.test(address)) return reply.code(400).send({ error: 'invalid address' });
    const row = await findAddress(pool, req.tenantId, address);
    if (!row) return reply.code(404).send({ error: 'not found' }); // someone else's/nonexistent — no details
    return {
      address: row.address,
      index: Number(row.index),
      label: row.label,
      createdAt: row.createdAt,
    };
  });
}
