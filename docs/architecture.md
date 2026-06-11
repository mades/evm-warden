# Architecture & ADRs

Multi-tenant service: EVM address generation (each tenant has its own mnemonic) and
transaction signing. The container with access to mnemonics/keys is **isolated from the internet**.

## Components & networks

```
internet ─▶ api ─(internal-app)─▶ signer   NO INTERNET; vault+master_key; derive/sign
            │ └(public)─▶ broadcaster ─▶ RPC   optional; no access to signer/DB
            └(internal-db)─▶ mysql            tenants, api_keys(sha256), addresses, sign_audit; NO private keys
```

- **api** — `public + internal-app + internal-db`. Ingress (`X-API-Key`→tenant), validation, rate limiting, audit, proxying.
- **signer** — `internal-app` only (`internal: true` → no NAT to the internet). Mnemonics held in memory from the vault; stateless.
- **broadcaster** — `public` only. Relays a signed tx to an RPC; no access to the signer/DB.
- **mysql** — `internal-db` only. Public data only.
- **cli** (admin, profile `tools`) — tenant/key management, see [operations.md](operations.md).

## Flows

- **Address** (`POST /v1/addresses`): api: api_key→tenant → atomically allocates index N
  (counter in DB) → `/derive {tenant,N}`→signer (`m/44'/60'/0'/0/N`) → stores (tenant,N,address) → returns address.
- **Sign** (`POST /v1/sign`): api: tenant → (tenant,address)→index (not yours → 404) →
  tx validation (chainId whitelist) → **audit before signing** → `/sign`→signer (derive→sign→zeroes the key) →
  augments audit with txHash → returns rawTransaction. `/v1/sign-and-broadcast` = the same + broadcaster→RPC, returns txHash.

## Stack

Node.js 20: signer (ethers v6), api/broadcaster (Fastify), cli (ethers+mysql2).
MySQL 8 (mini migrator `services/api/src/migrate.js`). Secrets — Docker secrets (dev),
KMS/Vault (prod). Tests — Vitest. Everything via Docker Compose.

## ADRs

**001 — Private keys are not stored.** The DB holds only `(tenant_id, index, address)`; the key
is derived from the mnemonic at signing time and zeroed. ✅ a DB compromise is safe; backup = vault+master-key. ❌ slightly more CPU.

**002 — Signer with no internet** (`internal: true`). ✅ even under RCE keys cannot be exfiltrated over the network, no telemetry. ❌ dependencies are build-time only.

**003 — MySQL.** ✅ familiar to the user. ❌ uint256 does NOT fit in `DECIMAL` (max 65 digits < ~78) → `tx_value` is stored as `VARCHAR(80)` (audit, no arithmetic). Atomic allocation: `UPDATE tenant_counters SET next_index = LAST_INSERT_ID(next_index)+1` + `SELECT LAST_INSERT_ID()` (reserves the OLD value; the form `LAST_INSERT_ID(next_index+1)` would return the NEW one — do not use).

**004 — Multi-tenant, one mnemonic per tenant**, all in a single AES-256-GCM vault. ✅ client isolation. ❌ the master key = all mnemonics, the vault = SPOF (mitigation: key rotation + backup pairs).

**005 — API key mapped in the DB.** `X-API-Key`; the DB holds only `sha256(key)`→tenant. ✅ simple; rotation (revoke + issue); audit by `api_key_hash`.

**006 — HMAC api↔signer.** Shared secret (Docker secret) + HMAC-SHA256 with timestamp+nonce (anti-replay). mTLS — later, once a PKI exists. (Why not JWT: the signature is bound to the request body, without JWT's envelope/replay window; minimal dependencies.)

**007 — Encrypted vault.** `vault/mnemonics.vault`, AES-256-GCM, 32-byte master key (Docker secret). Format `[IV 12][tag 16][ciphertext]`; plaintext `{version:1, tenants:{id:{mnemonic,createdAt}}}`. Changes go through `services/cli` (`vault.js`); the signer reloads on SIGHUP.

**008 — Signer does not validate on-chain state** (nonce/balance/gas). It trusts the api (which already verified the input); the signer is behind the perimeter.

**009 — Broadcaster is a separate isolated service** (`public` network only). The default stays `/v1/sign` (the client broadcasts itself). ✅ the only path with outbound RPC calls is isolated, RPC credentials live there only, less SSRF surface on the api; a separate HMAC secret. ❌ +1 service; broadcast idempotency is on the node side (nonce dedup).

**010 — The vault CLI is an offline admin tool, not a prod service.** It works with the master key in cleartext → run it in a controlled environment. ✅ in prod there is no plaintext key / no writes to the live vault (the signer reads a prepared vault read-only + the key from a KMS; `rotate` is prepared offline → deploy). Tenant data is split: secret→vault (offline commands), public→DB (tenant:add/apikey:* with a connection). Backup PAIRS (vault+key) → self-contained rollback. ❌ a backup pair = a decryptable bundle → store it like a key (in prod offline/KMS, separately).
