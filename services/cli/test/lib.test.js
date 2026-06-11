import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadVault, writeVault, backupPair, restorePair } from '../src/lib/vault-store.js';
import { genApiKey, genTenantId } from '../src/lib/db.js';
import { masterKeyFromHex, newMasterKeyHex } from '../src/lib/aes-gcm.js';

describe('cli lib', () => {
  it('genApiKey / genTenantId format', () => {
    expect(genApiKey()).toMatch(/^evk_[A-Za-z0-9_-]{43}$/);
    expect(genTenantId()).toMatch(/^tnt_[0-9a-f]{16}$/);
  });

  it('vault round-trip; missing → empty', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cli-'));
    const key = masterKeyFromHex(newMasterKeyHex());
    const vp = join(dir, 'mnemonics.vault');
    expect((await loadVault(vp, key)).tenants).toEqual({});
    const data = { version: 1, tenants: { t1: { mnemonic: 'm', createdAt: 'x' } } };
    await writeVault(vp, data, key);
    expect(await loadVault(vp, key)).toEqual(data);
  });

  it('backupPair creates a restorable pair', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cli-'));
    const keyHex = newMasterKeyHex();
    const key = masterKeyFromHex(keyHex);
    const vp = join(dir, 'mnemonics.vault');
    const kp = join(dir, 'key.hex');
    const bdir = join(dir, 'backups');
    await writeFile(kp, `${keyHex}\n`);
    await writeVault(vp, { version: 1, tenants: { a: { mnemonic: 'm', createdAt: 'x' } } }, key);

    const snap = await backupPair({ vaultPath: vp, masterKeyPath: kp, backupDir: bdir, backupsKeep: 30 });
    expect(snap).toBeTruthy();

    await writeVault(vp, { version: 1, tenants: {} }, key); // "lost" the tenant
    expect(Object.keys((await loadVault(vp, key)).tenants)).toEqual([]);
    await restorePair(snap, { vaultPath: vp, masterKeyPath: kp });
    expect(Object.keys((await loadVault(vp, key)).tenants)).toEqual(['a']);
  });

  it('backupPair returns null when vault is absent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cli-'));
    const snap = await backupPair({ vaultPath: join(dir, 'nope.vault'), masterKeyPath: join(dir, 'k'), backupDir: join(dir, 'b'), backupsKeep: 30 });
    expect(snap).toBeNull();
  });
});
