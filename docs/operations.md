# Operations — runbook

Running the service. See also [security.md](security.md) (threat model),
[architecture.md](architecture.md) (ADRs) and [send-transaction.md](send-transaction.md).

## Bring-up

```bash
cp .env.example .env
make gen                 # secrets (offline); in prod — master key from a KMS, not a file
make start               # build + up (api + signer + mysql), waits for healthy
make migrate             # database schema (idempotent)
# tenants/keys: dev — `make seed-db`; prod — the admin CLI (vault.js)
make security            # combined security gate
```

Check: `make ps` (all `healthy`), `curl localhost:8080/health` → `{status:ok,db:true,signer:true}`.

## Secrets and keys

Four Docker secrets back the stack:

| File | What it is | Used by |
|------|------------|---------|
| `secrets/vault_master_key.hex` | 32 bytes (64 hex) — AES-256-GCM key that decrypts the vault | signer, cli |
| `secrets/api_signer_hmac.txt` | shared secret for the api↔signer HMAC | signer, api |
| `secrets/api_broadcaster_hmac.txt` | shared secret for the api↔broadcaster HMAC | api, broadcaster |
| `secrets/mysql_password.txt` | DB password (`MYSQL_USER` and root) | mysql, api |

`make gen` creates any missing ones offline (idempotent). To generate by hand instead:

```bash
openssl rand -hex 32    > secrets/vault_master_key.hex
openssl rand -base64 32 > secrets/api_signer_hmac.txt
openssl rand -base64 32 > secrets/api_broadcaster_hmac.txt
openssl rand -base64 24 > secrets/mysql_password.txt
chmod 600 secrets/*.txt secrets/*.hex
```

Rotation:

| What | Command |
|------|---------|
| api↔signer HMAC | `make rotate-hmac` |
| MySQL password | `gen-secrets.mjs --force mysql_password` + `ALTER USER` + `make restart` |
| Vault master key | `make master-key-rotate` (re-encrypts the vault, see below) |
| Inspect/edit the vault | offline `scripts/vault-{decrypt,encrypt}.mjs` — see [Vault format & manual editing](#vault-format--manual-editing) |

⚠ In prod keep the vault master key in a KMS/Vault, not as a file on disk (a dev compromise).
`vault_master_key.hex` is critical — without it the tenant mnemonics are unrecoverable.

## Tenant and key management (admin CLI)

`vault.js` (via `make`) is an **admin tool**. Run it in a **controlled environment,
not in prod** (it works with the master key in cleartext). In prod the signer only reads
a prepared vault (read-only) + the key from a KMS. See ADR-010.

```bash
make vault-init                                   # master key + empty vault (idempotent)
make tenant-add NAME="Acme Inc"                   # new tenant: prints tenant_id + mnemonic ONCE
echo "word word ..." | make tenant-add NAME="X" IMPORT=1   # import your own mnemonic (stdin)
make tenant-list                                  # id / status / name
make tenant-export TENANT=tnt_xxx                 # mnemonic for backup (printed in cleartext)
make apikey-create TENANT=tnt_xxx LABEL=prod      # issue an API key (prints evk_… ONCE)
make apikey-revoke KEY_ID=42                       # revoke a key (effect ≤60s: cache expiry)
make vault-reload                                 # signer reloads the vault (SIGHUP)
```

Vault-only commands (no DB, offline): `vault-init`, `tenant-export`, `master-key-rotate`.
DB commands bring up mysql and write public data (tenants / api_keys-hash).

### Master key rotation

```bash
make master-key-rotate      # re-encrypts the vault with a new key, snapshots the old pair into backups
make restart                # signer reloads with the new key
```
Tenants/addresses do NOT change — this is only a change of the file's encryption key. You can
(and in prod should) prepare it offline: new vault + key → deploy → restart the signer.

### Vault backups — IN PAIRS

Before each vault change the CLI drops a snapshot into `vault/backups/<timestamp>/`:
`mnemonics.vault` + `vault_master_key.hex` (the key that decrypts it). We keep the
last 30. **Rollback:** copy both parts back to `vault/mnemonics.vault` +
`secrets/vault_master_key.hex` → `make restart`.

⚠ A backup pair = a **decryptable bundle** (vault + its key together). It is as
sensitive as the key itself: `vault/backups/` is gitignored and `600`; in **prod** store it
offline/KMS, and ideally keep **the key and the vault separately**.

## Vault format & manual editing

The vault is a binary AES-256-GCM blob: `[IV 12 bytes][auth tag 16 bytes][ciphertext]`,
master key from `secrets/vault_master_key.hex` (64 hex). Plaintext inside (ADR-007):

```json
{ "version": 1, "tenants": { "<id>": { "mnemonic": "...", "createdAt": "..." } } }
```

Normal tenant management goes through the admin CLI above. For low-level inspection or
recovery, `scripts/vault-{decrypt,encrypt}.mjs` operate on the raw file.

> ⚠ Run them **offline only** (`--network none`) — decryption prints mnemonics in cleartext.
> A network-less container guarantees they cannot leak.

A no-network node runner (repo mounted at `/repo`), run from the repo root:

```bash
node_offline() { docker run --rm --network none -u "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo node:20-alpine "$@"; }
```

Typical "edit by hand" cycle:

```bash
node_offline node scripts/vault-decrypt.mjs > plain.json   # 1. extract (mnemonics in cleartext!)
$EDITOR plain.json                                          # 2. edit the tenants
node_offline node scripts/vault-encrypt.mjs plain.json     # 3. re-encrypt (atomic write)
docker compose kill --signal SIGHUP signer                 # 4. reload (or: make restart)
shred -u plain.json                                        # 5. wipe the plaintext
```

## DB backup / restore

```bash
# backup (consistent snapshot)
docker compose exec -T mysql sh -lc \
  'mysqldump -uwarden -p"$(cat /run/secrets/mysql_password)" --single-transaction warden' \
  > backup_$(date +%F).sql

# restore
cat backup.sql | docker compose exec -T mysql sh -lc \
  'mysql -uwarden -p"$(cat /run/secrets/mysql_password)" warden'
```

It is critical to back up the **vault file + master key** (separately from each other) — without
them the tenant mnemonics are lost. The DB is recoverable without private data (it holds only public data).

## Broadcast (optional)

`broadcaster` submits signed txs to an RPC via `/v1/sign-and-broadcast`.
Configuration — `RPC_URLS` (JSON `chainId→url`), e.g. in `.env`:
`RPC_URLS={"11155111":"https://ethereum-sepolia-rpc.publicnode.com"}`. Empty → 503.
The broadcaster is on the `public` network only (internet to the RPC, no access to the signer/DB).
RPC keys (if a private provider) live only in the broadcaster.

A step-by-step send recipe — [send-transaction.md](send-transaction.md).

## Observability

- **Logs**: pino JSON to stdout. Fields `service` (`api`/`signer`), `traceId`, `level`, `msg`.
  An end-to-end `traceId` arrives/propagates in the `X-Trace-Id` header (api generates it and proxies it to the signer).
  Secrets/mnemonics/keys are not logged (static guard tests).
- **Metrics**: api exposes Prometheus on `:9090/metrics` — **on the internal network only**
  (the port is not published; scrape from monitoring on `internal-app`).
  `api_http_requests_total{route,status}`, `api_signer_request_duration_seconds{op,result}`,
  plus default process metrics.

## Graceful shutdown / scaling

- SIGTERM → stops accepting new requests, drains in-flight ones, closes the pool/metrics,
  `exit`. Force-exit after 10s; `stop_grace_period: 15s` in compose.
- api is **stateless** — scales horizontally. The API-key cache and rate limiter are
  **per-instance** (multiple replicas need a shared store, e.g. Redis — deferred).
- signer is stateless; the vault is read-only. signer replicas are fine.

## Troubleshooting

| Symptom | Where to look |
|---------|---------------|
| api won't start | `docker compose logs api` — DB/secrets unreachable? |
| `/health` `signer:false` | signer didn't come up / vault won't decrypt (wrong master key) |
| `/health` `db:false` | mysql not healthy / migrations not applied |
| signer unhealthy on start | corrupted vault or wrong `vault_master_key.hex` (fail-fast) |
| 401 on a valid key | key not seeded / `revoked`; check `api_keys` |
| 429 | rate limit triggered (`RATE_LIMIT_PER_MIN`) |
