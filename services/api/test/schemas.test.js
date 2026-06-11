import { describe, it, expect } from 'vitest';
import { signSchema, txSchema, createAddressSchema, validateTxPolicy } from '../src/schemas/index.js';

const ADDR = `0x${'a'.repeat(40)}`;
const cfg = { allowedChainIds: new Set(['1', '11155111']), maxTxDataBytes: 16 };

describe('schemas', () => {
  it('signSchema accepts valid', () => {
    expect(signSchema.safeParse({ address: ADDR, tx: { chainId: 1 } }).success).toBe(true);
  });

  it('signSchema rejects bad address', () => {
    expect(signSchema.safeParse({ address: '0xzzz', tx: { chainId: 1 } }).success).toBe(false);
  });

  it('txSchema is strict (rejects unknown field)', () => {
    expect(txSchema.safeParse({ chainId: 1, foo: 1 }).success).toBe(false);
  });

  it('txSchema rejects malformed to', () => {
    expect(txSchema.safeParse({ chainId: 1, to: 'nope' }).success).toBe(false);
  });

  it('createAddressSchema: label optional', () => {
    expect(createAddressSchema.safeParse({}).success).toBe(true);
    expect(createAddressSchema.safeParse({ label: 'user-1' }).success).toBe(true);
  });

  it('policy: chainId whitelist', () => {
    expect(validateTxPolicy({ chainId: 1 }, cfg).ok).toBe(true);
    expect(validateTxPolicy({ chainId: 999 }, cfg).ok).toBe(false);
  });

  it('policy: chainId accepts hex string', () => {
    expect(validateTxPolicy({ chainId: '0x1' }, cfg).ok).toBe(true);
  });

  it('policy: rejects oversized data', () => {
    const big = `0x${'ab'.repeat(20)}`; // 20 bytes > 16
    expect(validateTxPolicy({ chainId: 1, data: big }, cfg).ok).toBe(false);
  });

  it('policy: small data ok', () => {
    expect(validateTxPolicy({ chainId: 1, data: '0xabcd' }, cfg).ok).toBe(true);
  });
});
