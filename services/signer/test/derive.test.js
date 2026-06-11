import { describe, it, expect } from 'vitest';
import { derive } from '../src/derive.js';

// Known BIP39 test vectors, path m/44'/60'/0'/0/{index}.
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ANVIL = 'test test test test test test test test test test test junk';

describe('derive', () => {
  it('abandon×11+about, index 0 → known address', () => {
    expect(derive(ABANDON, 0).address).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
  });

  it('anvil mnemonic, index 0 → known address', () => {
    expect(derive(ANVIL, 0).address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  });

  it('returns checksummed address, 0x-public key and 0x-private key', () => {
    const { address, publicKey, privateKey } = derive(ABANDON, 3);
    expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(publicKey).toMatch(/^0x[0-9a-fA-F]{66}$/); // compressed
    expect(privateKey).toMatch(/^0x[0-9a-fA-F]{64}$/);
  });

  it('different indexes derive different addresses', () => {
    expect(derive(ABANDON, 0).address).not.toBe(derive(ABANDON, 1).address);
  });

  it('tenant isolation: same index, different mnemonic → different address', () => {
    expect(derive(ABANDON, 0).address).not.toBe(derive(ANVIL, 0).address);
  });

  it('rejects negative / non-integer index', () => {
    expect(() => derive(ABANDON, -1)).toThrow();
    expect(() => derive(ABANDON, 1.5)).toThrow();
  });

  it('rejects invalid mnemonic', () => {
    expect(() => derive('not a real mnemonic phrase at all here', 0)).toThrow();
  });
});
