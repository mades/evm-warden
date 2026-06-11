# Warden — EVM Signing Service

Warden is a production-ready, multi-tenant service for generating EVM addresses and signing transactions.

**Security by design:**
- The signer has no internet access (`internal: true`); private keys are never stored —
  they are derived on the fly from a mnemonic by index.
- Tenant mnemonics live in an AES-256-GCM encrypted vault; the master key exists only as a Docker secret.
- The database stores public data only (addresses, sha256 of API keys, audit log).

## Architecture

```
internet → [api] ──→ [signer]        (no internet)
            │   └──→ [broadcaster]   (optional, RPC)
            └──────→ [mysql]
```

Three Docker networks: `public` (ingress + internet for api/broadcaster), `internal-app`
(api↔signer, `internal: true`), `internal-db` (api↔mysql, `internal: true`).
Details + ADR-001…010 — [docs/architecture.md](docs/architecture.md).

## Services

- **signer** — derivation + signing, isolated from the internet.
- **api** — public ingress (`X-API-Key`→tenant), validation, audit, rate limiting, proxying to the signer.
- **broadcaster** (optional) — submits signed transactions to an RPC; `public` network only, no access to the signer/DB.
- **mysql** — public data.
- **cli** (admin, profile `tools`) — tenant/key management (`vault.js`).

## Quickstart

> Requires only Docker + Compose v2 and `make`. Helper commands run in containers;
> secret operations are offline (`--network none`). Run `make help` for all commands.

```bash
cp .env.example .env
make gen                                        # generate secrets (offline)
make start                                      # bring up the stack
make migrate                                    # database schema
make tenant-add NAME="Acme"                     # create a tenant (mnemonic is printed ONCE)
# echo "word word ..." | make tenant-add NAME="Acme" IMPORT=1   # import your own mnemonic (stdin)
make apikey-create TENANT=Acme LABEL=prod       # issue an API key (shown ONCE)
```

For dev fixtures (ready-made test tenants/keys): `make seed && make seed-db`.

## API

```bash
KEY=<evk_...>   # from apikey-create (or dev: make seed-db)

# allocate an address
curl -sX POST localhost:8080/v1/addresses -H "X-API-Key: $KEY" \
  -H content-type:application/json -d '{"label":"user-1"}'         # → 201 {address,index}

# sign (client broadcasts itself — the default path)
curl -sX POST localhost:8080/v1/sign -H "X-API-Key: $KEY" -H content-type:application/json \
  -d '{"address":"0x...","tx":{"chainId":11155111,"nonce":0,"gasLimit":"21000",
       "maxFeePerGas":"0x77359400","maxPriorityFeePerGas":"0x3b9aca00","to":"0x...","value":"0"}}'
# → {"rawTransaction":"0x02..."}

# optional: sign AND broadcast to the network (requires RPC_URLS)
curl -sX POST localhost:8080/v1/sign-and-broadcast -H "X-API-Key: $KEY" ...   # → {"txHash":"0x..."}
```

Someone else's address → `404`, chainId not whitelisted → `400`, no key → `401`, rate limit → `429`.
Step-by-step recipe — [docs/send-transaction.md](docs/send-transaction.md).

## Documentation

- [docs/architecture.md](docs/architecture.md) — components, data flows, ADR-001…010.
- [docs/operations.md](docs/operations.md) — runbook: secrets/rotation, tenants (CLI), vault/DB backups, broadcast, observability, troubleshooting.
- [docs/security.md](docs/security.md) — threat model, what is enforced, what is deferred.
- [docs/send-transaction.md](docs/send-transaction.md) — how to send a transaction.

## Repository layout

```
.
├── docker-compose.yml                 # orchestration, networks, secrets
├── services/{signer,api,broadcaster,cli}/
├── scripts/                           # utilities (vault, secrets, checks)
├── secrets/                           # Docker secrets (gitignored; only *.example in git)
├── vault/                             # encrypted vault + backups (gitignored)
└── docs/                              # documentation
```

## Status

All components are implemented and validated: isolated signer, multi-tenant api
(rate limiting/audit), MySQL schema, security gate, observability/CI, broadcaster (real
txHash on Sepolia), admin CLI for tenant/key management.

Some production-hardening items are intentionally deferred (mTLS, master key in a KMS,
distributed rate-limit store, external pentest) — see [docs/security.md](docs/security.md#deferred-not-in-this-phase).

## Disclaimer

This software has **not undergone an external security audit**. It handles key material and
signs transactions that can move funds — review the code, run it in a controlled environment,
and use it at your own risk. See [SECURITY.md](SECURITY.md) for responsible disclosure.

## License

[MIT](LICENSE).
