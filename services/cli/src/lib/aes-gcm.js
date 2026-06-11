// AES-256-GCM for the vault. A copy of services/signer/src/crypto/aes-gcm.js (shared format
// [IV 12][tag 16][ciphertext]). Duplicated on purpose: the cli image build context
// can't see the signer directory. Keep it in sync with the signer version.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const IV_LEN = 12;
export const TAG_LEN = 16;
export const KEY_LEN = 32;

function assertKey(masterKey) {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_LEN) {
    throw new Error(`master key must be ${KEY_LEN} bytes`);
  }
}

export function encrypt(plaintext, masterKey) {
  assertKey(masterKey);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, 'utf8');
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decrypt(blob, masterKey) {
  assertKey(masterKey);
  if (!Buffer.isBuffer(blob) || blob.length < IV_LEN + TAG_LEN) throw new Error('vault blob too short');
  const iv = blob.subarray(0, IV_LEN);
  const tag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = blob.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function masterKeyFromHex(hex) {
  const t = String(hex).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(t)) throw new Error('master key must be 64 hex chars (32 bytes)');
  return Buffer.from(t, 'hex');
}

export function newMasterKeyHex() {
  return randomBytes(KEY_LEN).toString('hex');
}
