// Working with the encrypted vault file: read, atomic write (fsync+rename),
// backup PAIRS (vault + master key, so a snapshot is self-contained and restorable).
import { readFile, writeFile, rename, mkdir, copyFile, chmod, readdir, rm, open, access } from 'node:fs/promises';
import { dirname } from 'node:path';
import { encrypt, decrypt, masterKeyFromHex } from './aes-gcm.js';

export async function readMasterKey(path) {
  return masterKeyFromHex(await readFile(path, 'utf8'));
}

export async function loadVault(vaultPath, masterKey) {
  try {
    const blob = await readFile(vaultPath);
    const data = JSON.parse(decrypt(blob, masterKey).toString('utf8'));
    if (data.version !== 1) throw new Error(`unsupported vault version ${data.version}`);
    if (typeof data.tenants !== 'object' || data.tenants === null) data.tenants = {};
    return data;
  } catch (err) {
    if (err.code === 'ENOENT') return { version: 1, tenants: {} };
    throw err;
  }
}

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

// Snapshot the PAIR (vault + key) before a change. Returns the snapshot path or null
// (if there's no vault yet — nothing to back up). Prunes old ones, keeping the last `keep`.
export async function backupPair({ vaultPath, masterKeyPath, backupDir, backupsKeep = 30 }) {
  if (!(await exists(vaultPath))) return null;
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = `${backupDir}/${ts}`;
  await mkdir(dir, { recursive: true });
  await copyFile(vaultPath, `${dir}/mnemonics.vault`);
  await copyFile(masterKeyPath, `${dir}/vault_master_key.hex`);
  await chmod(`${dir}/mnemonics.vault`, 0o600);
  await chmod(`${dir}/vault_master_key.hex`, 0o600);
  await prune(backupDir, backupsKeep);
  return dir;
}

async function prune(backupDir, keep) {
  let dirs;
  try {
    dirs = (await readdir(backupDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch { return; }
  for (let i = 0; i < dirs.length - keep; i++) {
    await rm(`${backupDir}/${dirs[i]}`, { recursive: true, force: true });
  }
}

export async function writeFileAtomic(path, data, mode = 0o600) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  const fh = await open(tmp, 'w', mode);
  try {
    await fh.writeFile(data);
    await fh.sync(); // durability before rename
  } finally {
    await fh.close();
  }
  await rename(tmp, path); // atomic on POSIX
}

export async function writeVault(vaultPath, data, masterKey) {
  await writeFileAtomic(vaultPath, encrypt(JSON.stringify(data), masterKey));
}

// Restore the vault (and key) from a pair snapshot — a rollback point.
export async function restorePair(backupDir, { vaultPath, masterKeyPath }, { withKey = false } = {}) {
  await copyFile(`${backupDir}/mnemonics.vault`, vaultPath);
  if (withKey) await copyFile(`${backupDir}/vault_master_key.hex`, masterKeyPath);
}

export async function removeVault(vaultPath) {
  await rm(vaultPath, { force: true });
}
