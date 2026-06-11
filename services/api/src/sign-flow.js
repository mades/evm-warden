// Shared signing flow (used by /v1/sign and /v1/sign-and-broadcast):
// resolve address (tenant-scoped) → audit BEFORE signing → signer.sign → augment audit with txHash.
import { findAddress } from './db/addresses.js';
import { insertAudit, setAuditTxHash } from './db/audit.js';

export class AddressNotFoundError extends Error {
  constructor() {
    super('address not found');
    this.name = 'AddressNotFoundError';
  }
}

export async function signForTenant({ pool, signerClient }, { tenantId, apiKeyHash, address, tx, traceId }) {
  const row = await findAddress(pool, tenantId, address);
  if (!row) throw new AddressNotFoundError();

  const auditId = await insertAudit(pool, {
    tenantId,
    address,
    chainId: BigInt(tx.chainId).toString(),
    txTo: tx.to ?? null,
    txValue: tx.value !== undefined ? BigInt(tx.value).toString() : '0',
    txNonce: tx.nonce !== undefined ? BigInt(tx.nonce).toString() : '0',
    txHash: null,
    apiKeyHash,
  });

  const { rawTransaction, txHash } = await signerClient.sign(tenantId, Number(row.index), tx, traceId);
  await setAuditTxHash(pool, auditId, txHash);
  return { rawTransaction, txHash };
}
