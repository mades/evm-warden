#!/usr/bin/env node
// vault.js — ADMIN CLI for tenant/key management. Run it in a CONTROLLED
// environment (not in prod): it works with the master key in cleartext.
//   - vault-only (offline, no DB): init, master-key:rotate, tenant:export
//   - touch the DB: tenant:add, apikey:create, apikey:revoke, tenant:list
//
// Commands that change the vault require the signer to reload (SIGHUP / make vault-reload).
import { Mnemonic, Wallet } from 'ethers';
import {
  readMasterKey, loadVault, backupPair, writeVault, writeFileAtomic,
  restorePair, removeVault,
} from './lib/vault-store.js';
import { connect, sha256, genApiKey, genTenantId } from './lib/db.js';
import { newMasterKeyHex, masterKeyFromHex, decrypt } from './lib/aes-gcm.js';
import { readFile } from 'node:fs/promises';

function loadConfig(env = process.env) {
  return {
    vaultPath: env.VAULT_PATH ?? '/app/vault/mnemonics.vault',
    masterKeyPath: env.MASTER_KEY_PATH ?? '/app/secrets/vault_master_key.hex',
    backupDir: env.BACKUP_DIR ?? '/app/vault/backups',
    backupsKeep: Number(env.BACKUPS_KEEP ?? 30),
    db: {
      host: env.MYSQL_HOST ?? 'mysql',
      port: Number(env.MYSQL_PORT ?? 3306),
      database: env.MYSQL_DATABASE ?? 'warden',
      user: env.MYSQL_USER ?? 'warden',
      passwordPath: env.MYSQL_PASSWORD_PATH ?? '/app/secrets/mysql_password.txt',
    },
  };
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else { args[key] = next; i += 1; }
    } else args._.push(a);
  }
  return args;
}

const die = (msg) => { console.error(`error: ${msg}`); process.exit(1); };

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8').trim();
}

// ---- commands --------------------------------------------------------------

async function cmdInit(cfg) {
  // master key (if absent)
  let created = [];
  try {
    await readFile(cfg.masterKeyPath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    await writeFileAtomic(cfg.masterKeyPath, `${newMasterKeyHex()}\n`);
    created.push('master-key');
  }
  const masterKey = await readMasterKey(cfg.masterKeyPath);
  // empty vault (if absent)
  try {
    await readFile(cfg.vaultPath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    await writeVault(cfg.vaultPath, { version: 1, tenants: {} }, masterKey);
    created.push('vault');
  }
  console.log(created.length ? `init: created — ${created.join(', ')}` : 'init: nothing created (everything already exists)');
}

async function cmdTenantAdd(cfg, args) {
  const name = typeof args.name === 'string' ? args.name : null;
  if (!name) die('tenant:add requires --name "..."');

  let mnemonic;
  if (args['import-mnemonic']) {
    process.stderr.write('Paste the mnemonic into stdin, then Ctrl-D:\n');
    mnemonic = await readStdin();
    try { Mnemonic.fromPhrase(mnemonic); } catch { die('invalid BIP39 mnemonic'); }
  } else {
    mnemonic = Wallet.createRandom().mnemonic.phrase;
  }

  const tenantId = genTenantId();
  const masterKey = await readMasterKey(cfg.masterKeyPath);
  const vault = await loadVault(cfg.vaultPath, masterKey);

  const conn = await connect(cfg.db);
  let backupDir = null;
  let vaultWritten = false;
  try {
    await conn.beginTransaction();
    await conn.query('INSERT INTO tenants (id, name) VALUES (?, ?)', [tenantId, name]);
    await conn.query('INSERT INTO tenant_counters (tenant_id, next_index) VALUES (?, 0)', [tenantId]);

    backupDir = await backupPair(cfg); // snapshot before writing
    vault.tenants[tenantId] = { mnemonic, createdAt: new Date().toISOString() };
    await writeVault(cfg.vaultPath, vault, masterKey);
    vaultWritten = true;

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    // vault rollback: restore from the snapshot, or remove it (if there was no vault before)
    if (vaultWritten) {
      if (backupDir) await restorePair(backupDir, cfg).catch(() => {});
      else await removeVault(cfg.vaultPath).catch(() => {});
    }
    throw err;
  } finally {
    await conn.end();
  }

  console.log('tenant created:');
  console.log(`  tenant_id: ${tenantId}`);
  console.log(`  name:      ${name}`);
  console.log(`  mnemonic:  ${mnemonic}`);
  console.log('\n⚠ The mnemonic is shown ONCE — store it safely. Then: make vault-reload (the signer reloads the vault).');
}

async function cmdTenantList(cfg) {
  const conn = await connect(cfg.db);
  try {
    const [rows] = await conn.query(
      'SELECT id, name, status, created_at FROM tenants ORDER BY created_at'
    );
    if (rows.length === 0) { console.log('(no tenants)'); return; }
    for (const r of rows) console.log(`${r.id}\t${r.status}\t${r.name}`);
  } finally {
    await conn.end();
  }
}

async function cmdTenantExport(cfg, args) {
  const tenant = typeof args.tenant === 'string' ? args.tenant : null;
  if (!tenant) die('tenant:export requires --tenant <id>');
  if (!args.confirm) die('add --confirm: the command will print the mnemonic in cleartext');
  const masterKey = await readMasterKey(cfg.masterKeyPath);
  const vault = await loadVault(cfg.vaultPath, masterKey);
  const entry = vault.tenants[tenant];
  if (!entry) die(`tenant ${tenant} not found in the vault`);
  console.log(entry.mnemonic);
}

async function cmdApikeyCreate(cfg, args) {
  const tenant = typeof args.tenant === 'string' ? args.tenant : null;
  if (!tenant) die('apikey:create requires --tenant <id>');
  const label = typeof args.label === 'string' ? args.label : null;

  const conn = await connect(cfg.db);
  try {
    const [t] = await conn.query('SELECT id FROM tenants WHERE id = ?', [tenant]);
    if (t.length === 0) die(`tenant ${tenant} not found in the DB`);
    const key = genApiKey();
    await conn.query(
      "INSERT INTO api_keys (key_hash, tenant_id, label, status) VALUES (?, ?, ?, 'active')",
      [sha256(key), tenant, label]
    );
    console.log('API key created (shown ONCE):');
    console.log(`  ${key}`);
    console.log(`  tenant: ${tenant}${label ? `  label: ${label}` : ''}`);
  } finally {
    await conn.end();
  }
}

async function cmdApikeyRevoke(cfg, args) {
  const keyId = args['key-id'];
  if (!keyId) die('apikey:revoke requires --key-id <n>');
  const conn = await connect(cfg.db);
  try {
    const [res] = await conn.query("UPDATE api_keys SET status = 'revoked' WHERE id = ?", [keyId]);
    if (res.affectedRows === 0) die(`api_key id=${keyId} not found`);
    console.log(`api_key id=${keyId} → revoked`);
  } finally {
    await conn.end();
  }
}

async function cmdMasterKeyRotate(cfg, args) {
  if (!args.confirm) die('master-key:rotate requires --confirm (re-encrypts the vault with a new key)');
  const oldKey = await readMasterKey(cfg.masterKeyPath);
  const vault = await loadVault(cfg.vaultPath, oldKey); // verifies the old key is valid

  const backupDir = await backupPair(cfg); // old vault + old key = rollback point
  const newKeyHex = newMasterKeyHex();
  const newKey = masterKeyFromHex(newKeyHex);

  // 1) vault with the new key
  await writeVault(cfg.vaultPath, vault, newKey);
  // 2) verify: reads back with the new key and matches
  try {
    const check = JSON.parse(decrypt(await readFile(cfg.vaultPath), newKey).toString('utf8'));
    if (JSON.stringify(check) !== JSON.stringify(vault)) throw new Error('mismatch');
  } catch (err) {
    if (backupDir) await restorePair(backupDir, cfg).catch(() => {}); // restore the old vault (under the old key)
    die(`verify of the new vault failed (${err.message}) — rolling back to the old key`);
  }
  // 3) only now swap the key file
  try {
    await writeFileAtomic(cfg.masterKeyPath, `${newKeyHex}\n`);
  } catch (err) {
    if (backupDir) await restorePair(backupDir, cfg).catch(() => {}); // restore the old vault, the key file is untouched
    die(`failed to write the new key (${err.message}) — rolling back the vault`);
  }

  console.log('master key rotated.');
  if (backupDir) console.log(`  backup pair (old vault+key): ${backupDir}`);
  console.log('  RESTART the signer with the new key: make restart (or docker compose restart signer)');
}

const HELP = `vault.js — tenant/key management (admin)
  init
  tenant:add --name "<name>" [--import-mnemonic]
  tenant:list
  tenant:export --tenant <id> --confirm
  apikey:create --tenant <id> [--label "<x>"]
  apikey:revoke --key-id <n>
  master-key:rotate --confirm`;

async function main() {
  const [, , command, ...rest] = process.argv;
  const args = parseArgs(rest);
  const cfg = loadConfig();
  switch (command) {
    case 'init': return cmdInit(cfg);
    case 'tenant:add': return cmdTenantAdd(cfg, args);
    case 'tenant:list': return cmdTenantList(cfg);
    case 'tenant:export': return cmdTenantExport(cfg, args);
    case 'apikey:create': return cmdApikeyCreate(cfg, args);
    case 'apikey:revoke': return cmdApikeyRevoke(cfg, args);
    case 'master-key:rotate': return cmdMasterKeyRotate(cfg, args);
    default:
      console.log(HELP);
      process.exit(command ? 1 : 0);
  }
}

main().catch((err) => { console.error(`error: ${err.message}`); process.exit(1); });
