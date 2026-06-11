# secrets/

Docker secrets for the stack. **Real files are never committed** — only `*.example` (and this README).

| File | What it is |
|------|------------|
| `vault_master_key.hex` | 32 bytes (64 hex) — AES-256-GCM key for the vault |
| `api_signer_hmac.txt` | api↔signer HMAC shared secret |
| `api_broadcaster_hmac.txt` | api↔broadcaster HMAC shared secret |
| `mysql_password.txt` | MySQL password |

Create them with `make gen` (offline, idempotent). Generation, rotation and backup are
documented in [docs/operations.md](../docs/operations.md#secrets-and-keys).

⚠ `vault_master_key.hex` is critical — without it the tenant mnemonics are unrecoverable.
Back it up to a KMS / offline storage, separately from the vault file.
