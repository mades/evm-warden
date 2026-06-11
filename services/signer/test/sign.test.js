import { describe, it, expect } from 'vitest';
import { Transaction } from 'ethers';
import { derive } from '../src/derive.js';
import { signTx } from '../src/sign.js';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('signTx', () => {
  const acct = derive(ABANDON, 0);

  const baseTx = {
    chainId: 1,
    nonce: 5,
    to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    value: '1000000000000000000', // 1 ETH as decimal string
    data: '0x',
    gasLimit: '21000',
    maxFeePerGas: '0x77359400',
    maxPriorityFeePerGas: '0x3b9aca00',
  };

  it('signs an EIP-1559 tx and recovers the correct from', async () => {
    const { rawTransaction: raw, txHash } = await signTx(acct.privateKey, baseTx);
    expect(raw).toMatch(/^0x02/); // typed tx, EIP-1559
    expect(txHash).toMatch(/^0x[0-9a-fA-F]{64}$/);
    const parsed = Transaction.from(raw);
    expect(parsed.hash).toBe(txHash);
    expect(parsed.from).toBe(acct.address);
    expect(parsed.chainId).toBe(1n);
    expect(parsed.value).toBe(1000000000000000000n);
    expect(parsed.nonce).toBe(5);
  });

  it('accepts hex-string numeric fields (BigInt-safe)', async () => {
    const { rawTransaction: raw, txHash } = await signTx(acct.privateKey, { ...baseTx, value: '0xde0b6b3a7640000' });
    expect(Transaction.from(raw).value).toBe(1000000000000000000n);
  });

  it('supports legacy (gasPrice) tx', async () => {
    const { maxFeePerGas, maxPriorityFeePerGas, ...legacy } = baseTx;
    const { rawTransaction: raw, txHash } = await signTx(acct.privateKey, { ...legacy, gasPrice: '20000000000' });
    const parsed = Transaction.from(raw);
    expect(parsed.type).toBe(0);
    expect(parsed.from).toBe(acct.address);
  });

  it('requires chainId', async () => {
    const { chainId, ...noChain } = baseTx;
    await expect(signTx(acct.privateKey, noChain)).rejects.toThrow(/chainId/);
  });

  it('rejects garbage numeric field', async () => {
    await expect(signTx(acct.privateKey, { ...baseTx, value: 'not-a-number' })).rejects.toThrow();
  });
});
