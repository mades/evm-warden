// Request schemas (zod) + config-dependent transaction validation.
import { z } from 'zod';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
// Numeric tx field: a string (decimal/0x-hex) or a safe number.
const numeric = z.union([z.string().min(1), z.number()]);

export const createAddressSchema = z.object({
  label: z.string().max(255).optional(),
}).strict();

export const txSchema = z.object({
  chainId: numeric,
  nonce: numeric.optional(),
  to: z.string().regex(ADDRESS_RE).nullable().optional(),
  value: numeric.optional(),
  data: z.string().regex(/^0x[0-9a-fA-F]*$/).optional(),
  gasLimit: numeric.optional(),
  maxFeePerGas: numeric.optional(),
  maxPriorityFeePerGas: numeric.optional(),
  gasPrice: numeric.optional(),
}).strict();

export const signSchema = z.object({
  address: z.string().regex(ADDRESS_RE),
  tx: txSchema,
}).strict();

/**
 * Config-dependent tx checks beyond format: chainId whitelist and data size.
 * @returns {{ok: true} | {ok: false, reason: string}}
 */
export function validateTxPolicy(tx, { allowedChainIds, maxTxDataBytes }) {
  let chainIdStr;
  try {
    chainIdStr = BigInt(tx.chainId).toString();
  } catch {
    return { ok: false, reason: 'invalid chainId' };
  }
  if (!allowedChainIds.has(chainIdStr)) {
    return { ok: false, reason: 'chainId not allowed' };
  }
  if (tx.data && tx.data !== '0x') {
    const bytes = (tx.data.length - 2) / 2; // hex → bytes
    if (bytes > maxTxDataBytes) return { ok: false, reason: 'tx data too large' };
  }
  return { ok: true };
}
