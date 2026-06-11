import { createHash } from 'node:crypto';

/** sha256 hex of the raw API key — that's all we store in the DB. */
export function hashApiKey(rawKey) {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

/**
 * Resolves an active api_key → tenant. Only an active key of an active tenant.
 * @returns {Promise<{tenantId: string} | null>}
 */
export async function findTenantByApiKey(pool, keyHash) {
  const [rows] = await pool.query(
    `SELECT k.tenant_id AS tenantId
       FROM api_keys k
       JOIN tenants t ON t.id = k.tenant_id
      WHERE k.key_hash = ? AND k.status = 'active' AND t.status = 'active'
      LIMIT 1`,
    [keyHash]
  );
  return rows[0] ?? null;
}
