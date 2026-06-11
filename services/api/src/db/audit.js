// Sign audit log. Written BEFORE calling the signer (without tx_hash), then
// augmented with the hash after a successful sign (security: if the audit fails,
// the tx is not signed).
export async function insertAudit(pool, row) {
  const [res] = await pool.query(
    `INSERT INTO sign_audit
       (tenant_id, address, chain_id, tx_to, tx_value, tx_nonce, tx_hash, api_key_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.tenantId,
      row.address.toLowerCase(),
      String(row.chainId),
      row.txTo ? row.txTo.toLowerCase() : null,
      String(row.txValue ?? '0'),
      String(row.txNonce ?? '0'),
      row.txHash ?? null,
      row.apiKeyHash,
    ]
  );
  return res.insertId;
}

export async function setAuditTxHash(pool, id, txHash) {
  await pool.query('UPDATE sign_audit SET tx_hash = ? WHERE id = ?', [txHash, id]);
}
