#!/usr/bin/env node
// DEV/OPS: decrypt the vault file and print plaintext JSON to stdout.
//
// ⚠ Prints MNEMONICS in cleartext. Run ONLY offline (`--network none`)
// and do not persist the output to disk unless necessary.
//
//   node scripts/vault-decrypt.mjs [vaultPath]
//
// Master key source: secrets/vault_master_key.hex (or env MASTER_KEY_PATH).
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decrypt, masterKeyFromHex } from '../services/signer/src/crypto/aes-gcm.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MASTER_KEY_PATH = process.env.MASTER_KEY_PATH ?? resolve(ROOT, 'secrets/vault_master_key.hex');
const VAULT_PATH = process.argv[2] ?? process.env.VAULT_PATH ?? resolve(ROOT, 'vault/mnemonics.vault');

const masterKey = masterKeyFromHex(await readFile(MASTER_KEY_PATH, 'utf8'));
const blob = await readFile(VAULT_PATH);
const plaintext = decrypt(blob, masterKey).toString('utf8'); // throws on wrong key / corruption

process.stdout.write(plaintext.endsWith('\n') ? plaintext : `${plaintext}\n`);
