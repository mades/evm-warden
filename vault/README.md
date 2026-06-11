# vault/

The encrypted tenant-mnemonic vault.

- `mnemonics.vault` — AES-256-GCM blob, **never committed**
- `backups/` — timestamped snapshot pairs (vault + key), **never committed**

The format is `[IV 12][tag 16][ciphertext]` over `{ "version": 1, "tenants": { ... } }`
(ADR-007 in [docs/architecture.md](../docs/architecture.md)). Normal management is the admin
CLI; the format, manual decrypt/encrypt and backups are documented in
[docs/operations.md](../docs/operations.md#vault-format--manual-editing).

**Never** commit a real vault file.
