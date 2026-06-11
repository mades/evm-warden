// MnemonicStore — an abstraction over the mnemonic storage.
// Lets you swap EncryptedFileStore for a KMS adapter without rewriting the signer.
//
// interface MnemonicStore {
//   load(): Promise<void>     // reads + decrypts the source, populates memory
//   get(tenantId): string     // tenant mnemonic; throws TenantNotFoundError if absent
//   has(tenantId): boolean
//   list(): string[]          // tenant ids only, NOT mnemonics
//   get size(): number
//   get loaded(): boolean     // whether the source was actually loaded (vault file exists)
// }

export class TenantNotFoundError extends Error {
  constructor(tenantId) {
    super('tenant not found');
    this.name = 'TenantNotFoundError';
    this.tenantId = tenantId;
  }
}
