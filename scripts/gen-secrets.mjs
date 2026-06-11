#!/usr/bin/env node
// Generate / rotate Docker secrets. Only node:crypto — run it OFFLINE
// (`--network none`) so key material physically cannot leak over the network.
//
//   node scripts/gen-secrets.mjs                  # create MISSING ones (idempotent)
//   node scripts/gen-secrets.mjs --force NAME     # rotate a specific secret
//
// NAME ∈ { vault_master_key | api_signer_hmac | mysql_password }
import { writeFile, chmod, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SECRETS_DIR = resolve(ROOT, 'secrets');

const SPEC = {
  vault_master_key: {
    file: 'vault_master_key.hex',
    gen: () => randomBytes(32).toString('hex'),
    rotatable: false,
    note: 'rotating the master key = RE-ENCRYPTING the vault (admin CLI). A direct regeneration ' +
          'would make the existing vault unreadable. Blocked on purpose.',
  },
  api_signer_hmac: {
    file: 'api_signer_hmac.txt',
    gen: () => randomBytes(32).toString('base64'),
    rotatable: true,
    note: 'after rotation restart both services: `make restart` (or signer+api).',
  },
  api_broadcaster_hmac: {
    file: 'api_broadcaster_hmac.txt',
    gen: () => randomBytes(32).toString('base64'),
    rotatable: true,
    note: 'after rotation restart api and broadcaster.',
  },
  mysql_password: {
    file: 'mysql_password.txt',
    gen: () => randomBytes(24).toString('base64'),
    rotatable: true,
    note: 'after rotation run `ALTER USER ... IDENTIFIED BY ...` in MySQL, otherwise api cannot connect.',
  },
};

const args = process.argv.slice(2);
const force = args.includes('--force');
const names = args.filter((a) => !a.startsWith('--'));
const targets = names.length ? names : Object.keys(SPEC);

async function exists(p) {
  try { await access(p, constants.F_OK); return true; } catch { return false; }
}

let failed = false;
for (const name of targets) {
  const spec = SPEC[name];
  if (!spec) { console.error(`✗ unknown secret: ${name}`); failed = true; continue; }
  const path = resolve(SECRETS_DIR, spec.file);
  const present = await exists(path);

  if (present && !force) {
    console.log(`= ${spec.file} already exists — skipping (--force to rotate)`);
    continue;
  }
  if (present && force && !spec.rotatable) {
    console.error(`✗ ${name}: ${spec.note}`);
    failed = true;
    continue;
  }

  await writeFile(path, `${spec.gen()}\n`, { mode: 0o600 });
  await chmod(path, 0o600); // in case the file already existed with different perms
  console.log(`${present ? '↻ rotated' : '+ created'}: ${spec.file}`);
  if (spec.note && spec.rotatable) console.log(`  ⚠ ${spec.note}`);
}

process.exit(failed ? 1 : 0);
