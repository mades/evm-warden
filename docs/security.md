# Security — operational summary

Ops-facing digest. Architectural rationale (ADRs) — in [architecture.md](architecture.md).

## Trust boundaries

See the component/network diagram in [architecture.md](architecture.md#components--networks). The boundaries:

- **client → api**: API key (`X-API-Key`), the DB holds only `sha256(key)`.
- **api → signer**: HMAC-SHA256 (timestamp + nonce + body), 30s window, anti-replay.
- **signer**: `internal: true` network — no internet; mnemonics only in memory from the
  encrypted vault; master key — a Docker secret.
- **mysql**: `internal: true` network; no private keys.

## What is enforced (and where)

| Control | Where |
|---------|-------|
| Private keys are not stored (on-the-fly derivation) | signer `derive.js`/`sign.js` |
| Mnemonics in an AES-256-GCM vault, master key as a Docker secret | signer `vault/`, compose secrets |
| Signer with no internet | compose `internal-app: internal: true` |
| HMAC api↔signer + anti-replay (30s window, nonce cache) | signer `auth.js`, api `signer-client.js` |
| API key → sha256 → tenant; negative cache | api `middleware/auth.js`, `db/api-keys.js` |
| All DB queries scoped by tenant_id; cross-tenant → 404 | api `db/*`, `routes/*` |
| `chainId` whitelist; `data` size limit | api `schemas/`, `config.js` |
| Rate limit per API key (429) | api `middleware/rate-limit.js` |
| Audit log before signing | api `routes/sign.js`, `db/audit.js` |
| Broadcaster isolated: `public` network only, no access to signer/DB; separate HMAC | compose, `broadcaster/auth.js` |
| Containers: non-root, read_only, cap_drop ALL, no-new-privileges | compose, Dockerfile |
| Secrets only via Docker secrets; `secrets/`+`vault/` gitignored | compose, `.gitignore` |
| Code does not log secrets | static tests `no-secret-logging`/`no-outbound` |

## Verification

```bash
make start && make migrate && make seed-db   # bring up the stack
make security                                # combined security gate
make tests && make lint                      # unit tests + no-outbound (offline)
```

`make security` checks: no secrets in git; `.gitignore` covers `secrets/`/`vault/`;
no secret logging; signer isolation; api `401` without a key, cross-tenant `404`,
rate limit `429`.

## Deferred (not in this phase)

- **mTLS api↔signer** (ADR-006) — currently symmetric HMAC via a Docker secret;
  asymmetric/PKI — once key infrastructure exists.
- **Distributed rate-limit store** (Redis) — the current limiter is per-instance.
- **Master key in a KMS/Vault** — currently a plaintext file on disk next to the vault
  (a dev compromise); in prod move it to a KMS and back it up separately from the vault file.
- External pentest / fuzzing.
