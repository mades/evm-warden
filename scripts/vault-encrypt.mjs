#!/usr/bin/env node
// DEV/OPS: encrypt a plaintext JSON file into the vault file (AES-256-GCM).
//
// Run offline (`--network none`). The write is atomic (tmp + rename).
// After writing, the signer reloads the vault on SIGHUP (`make restart` or
// `docker compose kill --signal SIGHUP signer`).
//
//   node scripts/vault-encrypt.mjs <plaintext.json> [outVaultPath]
//   cat plain.json | node scripts/vault-encrypt.mjs -   [outVaultPath]
//
// Expected plaintext format: { "version": 1, "tenants": { "<id>": { "mnemonic": "...", "createdAt": "..." } } }
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encrypt, masterKeyFromHex } from '../services/signer/src/crypto/aes-gcm.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MASTER_KEY_PATH = process.env.MASTER_KEY_PATH ?? resolve(ROOT, 'secrets/vault_master_key.hex');

const inArg = process.argv[2];
if (!inArg) {
  console.error('usage: vault-encrypt.mjs <plaintext.json|-> [outVaultPath]');
  process.exit(2);
}
const OUT = process.argv[3] ?? process.env.VAULT_PATH ?? resolve(ROOT, 'vault/mnemonics.vault');

const raw = inArg === '-'
  ? await readFile(0, 'utf8')                       // stdin
  : await readFile(resolve(process.cwd(), inArg), 'utf8');

// Light structure validation so we don't accidentally encrypt garbage.
let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  console.error('input is not valid JSON');
  process.exit(1);
}
if (parsed.version !== 1 || typeof parsed.tenants !== 'object' || parsed.tenants === null) {
  console.error('expected { "version": 1, "tenants": { ... } }');
  process.exit(1);
}

const masterKey = masterKeyFromHex(await readFile(MASTER_KEY_PATH, 'utf8'));
const blob = encrypt(JSON.stringify(parsed), masterKey);

await mkdir(dirname(OUT), { recursive: true });
const tmp = `${OUT}.tmp`;
await writeFile(tmp, blob);
await rename(tmp, OUT); // atomic on POSIX

console.log(`encrypted ${Object.keys(parsed.tenants).length} tenants → ${OUT}`);
