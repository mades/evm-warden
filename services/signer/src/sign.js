// Sign an EVM transaction with a private key.
// Numeric fields are accepted as strings (decimal or 0x-hex) — BigInt-safe.
// chainId is required. The signer does NOT validate on-chain state (ADR-008).
import { Wallet, Transaction } from 'ethers';

function toBigInt(value, field) {
  if (value === undefined || value === null) return undefined;
  try {
    return BigInt(value); // understands both "123" and "0x7b"
  } catch {
    throw new Error(`invalid numeric field: ${field}`);
  }
}

function normalizeTx(tx) {
  if (tx == null || typeof tx !== 'object') throw new Error('tx must be an object');
  if (tx.chainId === undefined || tx.chainId === null) throw new Error('chainId is required');

  const req = {
    chainId: toBigInt(tx.chainId, 'chainId'),
    to: tx.to ?? null,
    value: toBigInt(tx.value, 'value') ?? 0n,
    data: tx.data ?? '0x',
  };
  if (tx.nonce !== undefined && tx.nonce !== null) req.nonce = Number(tx.nonce);
  const gasLimit = toBigInt(tx.gasLimit, 'gasLimit');
  if (gasLimit !== undefined) req.gasLimit = gasLimit;

  const maxFee = toBigInt(tx.maxFeePerGas, 'maxFeePerGas');
  const maxPrio = toBigInt(tx.maxPriorityFeePerGas, 'maxPriorityFeePerGas');
  const gasPrice = toBigInt(tx.gasPrice, 'gasPrice');

  if (maxFee !== undefined || maxPrio !== undefined) {
    req.type = 2; // EIP-1559
    if (maxFee !== undefined) req.maxFeePerGas = maxFee;
    if (maxPrio !== undefined) req.maxPriorityFeePerGas = maxPrio;
  } else if (gasPrice !== undefined) {
    req.type = 0; // legacy
    req.gasPrice = gasPrice;
  }
  return req;
}

/**
 * @param {string} privateKey 0x-hex private key
 * @param {object} tx transaction fields
 * @returns {Promise<{rawTransaction: string, txHash: string}>}
 */
export async function signTx(privateKey, tx) {
  const wallet = new Wallet(privateKey);
  const request = normalizeTx(tx);
  const rawTransaction = await wallet.signTransaction(request);
  const txHash = Transaction.from(rawTransaction).hash; // keccak of the signed tx
  return { rawTransaction, txHash };
}

export const __test__ = { normalizeTx };
