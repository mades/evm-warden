// Atomic allocation of a tenant's derivation index.
//
// MySQL idiom: `SET next_index = LAST_INSERT_ID(next_index) + 1` —
// LAST_INSERT_ID(x) both returns and remembers x (the OLD next_index value),
// then next_index is incremented. So we atomically reserve the OLD index
// (0-based) and advance the counter. InnoDB takes a row lock on the counter row →
// under contention allocations serialize, with no gaps or duplicates.
//
// Important: both queries run on the SAME connection (LAST_INSERT_ID() is per-connection).

/**
 * @param {import('mysql2/promise').PoolConnection} conn in an open transaction
 * @param {string} tenantId
 * @returns {Promise<string>} the reserved index (as a string, bigint-safe)
 */
export async function allocateIndex(conn, tenantId) {
  const [res] = await conn.query(
    'UPDATE tenant_counters SET next_index = LAST_INSERT_ID(next_index) + 1 WHERE tenant_id = ?',
    [tenantId]
  );
  if (res.affectedRows === 0) {
    throw new Error(`no tenant_counters row for tenant ${tenantId}`);
  }
  const [[row]] = await conn.query('SELECT LAST_INSERT_ID() AS idx');
  return String(row.idx);
}
