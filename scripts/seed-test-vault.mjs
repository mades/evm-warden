#!/usr/bin/env node
// DEV-ONLY: seed the vault with known test tenants.
// Full tenant management is the admin CLI. This is fixtures only.
//
// Uses only node:crypto (via crypto/aes-gcm.js) — no npm dependencies,
// so it can run in a one-off node container without `npm install`.
//
// Run (from the repo root):
//   node scripts/seed-test-vault.mjs
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encrypt, masterKeyFromHex } from '../services/signer/src/crypto/aes-gcm.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MASTER_KEY_PATH = process.env.MASTER_KEY_PATH ?? resolve(ROOT, 'secrets/vault_master_key.hex');
const VAULT_PATH = process.env.VAULT_PATH ?? resolve(ROOT, 'vault/mnemonics.vault');

// Known valid BIP39 phrases (public test vectors, NOT for prod).
const TENANTS = {
  tenant_test: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  tenant_a: 'test test test test test test test test test test test junk',
  tenant_b: 'legal winner thank year wave sausage worth useful legal winner thank yellow',
};

const masterKey = masterKeyFromHex(await readFile(MASTER_KEY_PATH, 'utf8'));
const now = new Date().toISOString();
const tenants = Object.fromEntries(
  Object.entries(TENANTS).map(([id, mnemonic]) => [id, { mnemonic, createdAt: now }])
);
const blob = encrypt(JSON.stringify({ version: 1, tenants }), masterKey);

await mkdir(dirname(VAULT_PATH), { recursive: true });
const tmp = `${VAULT_PATH}.tmp`;
await writeFile(tmp, blob);
await rename(tmp, VAULT_PATH); // atomic on POSIX

console.log(`seeded ${Object.keys(TENANTS).length} tenants → ${VAULT_PATH}`);
console.log('tenants:', Object.keys(TENANTS).join(', '));
