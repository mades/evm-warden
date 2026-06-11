// AES-256-GCM for the vault file.
// Blob format: [IV 12 bytes][auth tag 16 bytes][ciphertext ...]  (ADR-007).
// Pure node:crypto, no external dependencies — reused by the CLI.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const ALGO = 'aes-256-gcm';
export const IV_LEN = 12;
export const TAG_LEN = 16;
export const KEY_LEN = 32;

function assertKey(masterKey) {
  if (!Buffer.isBuffer(masterKey) || masterKey.length !== KEY_LEN) {
    throw new Error(`master key must be ${KEY_LEN} bytes`);
  }
}

/**
 * @param {string|Buffer} plaintext
 * @param {Buffer} masterKey 32 bytes
 * @returns {Buffer} [IV][tag][ciphertext]
 */
export function encrypt(plaintext, masterKey) {
  assertKey(masterKey);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, masterKey, iv);
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, 'utf8');
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

/**
 * Decrypts the blob. Throws if the auth tag does not match (corruption / wrong key).
 * @param {Buffer} blob
 * @param {Buffer} masterKey 32 bytes
 * @returns {Buffer} plaintext
 */
export function decrypt(blob, masterKey) {
  assertKey(masterKey);
  if (!Buffer.isBuffer(blob) || blob.length < IV_LEN + TAG_LEN) {
    throw new Error('vault blob too short');
  }
  const iv = blob.subarray(0, IV_LEN);
  const tag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = blob.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, masterKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Parses a master key from hex (64 chars) into a 32-byte Buffer. */
export function masterKeyFromHex(hex) {
  const trimmed = String(hex).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error('master key must be 64 hex chars (32 bytes)');
  }
  return Buffer.from(trimmed, 'hex');
}
