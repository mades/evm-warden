// Tenant addresses. All operations are scoped by tenant_id.
// In the DB the address is stored lowercased (for lookup/uniqueness); api responses
// also return lowercased (a valid EVM address; EIP-55 checksum is cosmetic, we don't
// do it in the api to avoid pulling in a keccak dependency).
import { allocateIndex } from './counters.js';

/**
 * Atomic: reserves an index → derives the address from the signer → writes to the DB.
 * All in one transaction; the signer call inside holds the counter row lock, which
 * serializes allocation (no gaps). On any error — ROLLBACK (the index is not lost).
 * @returns {Promise<{address: string, index: number}>}
 */
export async function createAddress(pool, signerClient, tenantId, label, traceId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const index = await allocateIndex(conn, tenantId);
    const { address } = await signerClient.derive(tenantId, Number(index), traceId);
    await conn.query(
      'INSERT INTO addresses (tenant_id, derivation_index, address, label) VALUES (?, ?, ?, ?)',
      [tenantId, index, address.toLowerCase(), label ?? null]
    );
    await conn.commit();
    return { address: address.toLowerCase(), index: Number(index) };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Finds an address ONLY within the tenant. Someone else's/nonexistent → null (→ 404).
 * @returns {Promise<{address, index, label, createdAt} | null>}
 */
export async function findAddress(pool, tenantId, address) {
  const [rows] = await pool.query(
    `SELECT address, derivation_index AS \`index\`, label, created_at AS createdAt
       FROM addresses
      WHERE tenant_id = ? AND address = ?
      LIMIT 1`,
    [tenantId, address.toLowerCase()]
  );
  return rows[0] ?? null;
}
