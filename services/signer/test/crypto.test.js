import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { encrypt, decrypt, masterKeyFromHex } from '../src/crypto/aes-gcm.js';

describe('aes-gcm', () => {
  const key = randomBytes(32);

  it('encrypt → decrypt is identity', () => {
    const msg = JSON.stringify({ hello: 'world', n: 42 });
    const blob = encrypt(msg, key);
    expect(decrypt(blob, key).toString('utf8')).toBe(msg);
  });

  it('layout is [IV 12][tag 16][ciphertext]', () => {
    const blob = encrypt('x', key);
    expect(blob.length).toBeGreaterThanOrEqual(12 + 16 + 1);
  });

  it('wrong master key fails (auth tag)', () => {
    const blob = encrypt('secret', key);
    expect(() => decrypt(blob, randomBytes(32))).toThrow();
  });

  it('tampered IV fails', () => {
    const blob = encrypt('secret', key);
    blob[0] ^= 0xff;
    expect(() => decrypt(blob, key)).toThrow();
  });

  it('tampered ciphertext fails', () => {
    const blob = encrypt('secret', key);
    blob[blob.length - 1] ^= 0xff;
    expect(() => decrypt(blob, key)).toThrow();
  });

  it('rejects non-32-byte key', () => {
    expect(() => encrypt('x', randomBytes(16))).toThrow();
  });

  it('masterKeyFromHex parses 64 hex chars', () => {
    const hex = 'ab'.repeat(32);
    expect(masterKeyFromHex(hex + '\n').length).toBe(32);
    expect(() => masterKeyFromHex('zz')).toThrow();
  });
});
