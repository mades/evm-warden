// EncryptedFileStore — a MnemonicStore implementation over the encrypted vault file.
//
// load() behavior:
//   - no file (ENOENT)              → empty store, loaded=false (fresh start with no tenants)
//   - file present, tag mismatch    → throws (fail-fast on start / reload rejected)
//   - invalid format/version/BIP39  → throws
//
// load() is atomic with respect to memory: the new Map is assigned only after a
// fully successful parse. If load() fails on reload, the old snapshot is intact.
import { readFile } from 'node:fs/promises';
import { Mnemonic } from 'ethers';
import { decrypt } from '../crypto/aes-gcm.js';
import { TenantNotFoundError } from './store.js';

export { TenantNotFoundError };

const SUPPORTED_VERSION = 1;

export class EncryptedFileStore {
  #vaultPath;
  #masterKey;
  #tenants = new Map();
  #loaded = false;

  constructor({ vaultPath, masterKey }) {
    if (!vaultPath) throw new Error('vaultPath required');
    if (!Buffer.isBuffer(masterKey)) throw new Error('masterKey must be a Buffer');
    this.#vaultPath = vaultPath;
    this.#masterKey = masterKey;
  }

  async load() {
    let blob;
    try {
      blob = await readFile(this.#vaultPath);
    } catch (err) {
      if (err.code === 'ENOENT') {
        // Fresh install: the vault does not exist yet. Start empty.
        this.#tenants = new Map();
        this.#loaded = false;
        return;
      }
      throw err;
    }

    const plaintext = decrypt(blob, this.#masterKey); // throws on tamper / wrong key
    let parsed;
    try {
      parsed = JSON.parse(plaintext.toString('utf8'));
    } catch {
      throw new Error('vault plaintext is not valid JSON');
    }
    if (parsed.version !== SUPPORTED_VERSION) {
      throw new Error(`unsupported vault version: ${parsed.version}`);
    }

    const next = new Map();
    for (const [tenantId, entry] of Object.entries(parsed.tenants ?? {})) {
      // Accept both formats: { id: "phrase" } and { id: { mnemonic, createdAt } }.
      const phrase = (typeof entry === 'string' ? entry : entry?.mnemonic);
      if (typeof phrase !== 'string' || phrase.trim() === '') {
        throw new Error(`tenant ${tenantId}: missing mnemonic`);
      }
      const normalized = phrase.trim();
      try {
        Mnemonic.fromPhrase(normalized); // BIP39 validation (checksum)
      } catch {
        throw new Error(`tenant ${tenantId}: invalid BIP39 mnemonic`);
      }
      next.set(tenantId, normalized);
    }

    this.#tenants = next;
    this.#loaded = true;
  }

  get(tenantId) {
    const phrase = this.#tenants.get(tenantId);
    if (phrase === undefined) throw new TenantNotFoundError(tenantId);
    return phrase;
  }

  has(tenantId) {
    return this.#tenants.has(tenantId);
  }

  list() {
    return [...this.#tenants.keys()];
  }

  get size() {
    return this.#tenants.size;
  }

  get loaded() {
    return this.#loaded;
  }
}
