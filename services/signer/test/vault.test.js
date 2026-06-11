import { describe, it, expect, beforeAll } from 'vitest';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { encrypt } from '../src/crypto/aes-gcm.js';
import { EncryptedFileStore, TenantNotFoundError } from '../src/vault/encrypted-file.js';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ANVIL = 'test test test test test test test test test test test junk';

function vaultBlob(masterKey, tenants) {
  return encrypt(JSON.stringify({ version: 1, tenants }), masterKey);
}

describe('EncryptedFileStore', () => {
  let dir;
  const masterKey = randomBytes(32);
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vault-'));
  });

  it('loads tenants and resolves mnemonics (object form)', async () => {
    const p = join(dir, 'a.vault');
    await writeFile(p, vaultBlob(masterKey, {
      tenant_test: { mnemonic: ABANDON, createdAt: '2026-01-01T00:00:00Z' },
      tenant_a: { mnemonic: ANVIL },
    }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey });
    await store.load();
    expect(store.loaded).toBe(true);
    expect(store.size).toBe(2);
    expect(store.has('tenant_test')).toBe(true);
    expect(store.list().sort()).toEqual(['tenant_a', 'tenant_test']);
    expect(store.get('tenant_test')).toBe(ABANDON);
  });

  it('accepts flat-string tenant form', async () => {
    const p = join(dir, 'flat.vault');
    await writeFile(p, vaultBlob(masterKey, { t: ABANDON }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey });
    await store.load();
    expect(store.get('t')).toBe(ABANDON);
  });

  it('missing file → empty store, loaded=false', async () => {
    const store = new EncryptedFileStore({ vaultPath: join(dir, 'nope.vault'), masterKey });
    await store.load();
    expect(store.loaded).toBe(false);
    expect(store.size).toBe(0);
  });

  it('get unknown tenant throws TenantNotFoundError', async () => {
    const p = join(dir, 'b.vault');
    await writeFile(p, vaultBlob(masterKey, { t: ABANDON }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey });
    await store.load();
    expect(() => store.get('missing')).toThrow(TenantNotFoundError);
  });

  it('wrong master key → load throws (fail-fast)', async () => {
    const p = join(dir, 'c.vault');
    await writeFile(p, vaultBlob(masterKey, { t: ABANDON }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey: randomBytes(32) });
    await expect(store.load()).rejects.toThrow();
  });

  it('invalid BIP39 mnemonic → load throws', async () => {
    const p = join(dir, 'd.vault');
    await writeFile(p, vaultBlob(masterKey, { t: { mnemonic: 'totally not a valid bip39 phrase here ok' } }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey });
    await expect(store.load()).rejects.toThrow(/BIP39/);
  });

  it('failed reload keeps previous snapshot intact', async () => {
    const p = join(dir, 'e.vault');
    await writeFile(p, vaultBlob(masterKey, { t: ABANDON }));
    const store = new EncryptedFileStore({ vaultPath: p, masterKey });
    await store.load();
    expect(store.size).toBe(1);

    const bad = vaultBlob(masterKey, { t: ABANDON });
    bad[bad.length - 1] ^= 0xff; // corrupt the ciphertext
    await writeFile(p, bad);
    await expect(store.load()).rejects.toThrow();
    expect(store.size).toBe(1);
    expect(store.get('t')).toBe(ABANDON);
  });
});
