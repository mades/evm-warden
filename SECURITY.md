# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities **privately**, not via public issues.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab
and click **"Report a vulnerability"**. This opens a private advisory visible only to
the maintainers.

Please include:
- a description of the issue and its impact,
- steps to reproduce (or a proof of concept),
- affected component(s) (`signer`, `api`, `broadcaster`, `cli`) and version/commit.

We aim to acknowledge a report within a few days and will keep you updated on the fix
and disclosure timeline.

## Scope

This project signs transactions and handles key material. Of particular interest:
- anything that could expose a mnemonic or derived private key,
- anything that weakens the signer's network isolation (`internal: true`),
- cross-tenant access (one tenant reaching another tenant's addresses/keys),
- authentication/authorization bypass (API key, HMAC api↔signer/broadcaster),
- replay or signature-forgery against the internal HMAC contract.

See [docs/security.md](docs/security.md) for the threat model and enforced controls.

## No warranty / not audited

This software has **not undergone an external security audit**. It is provided as-is
(see [LICENSE](LICENSE)). Review the code, run it in a controlled environment, and use
it at your own risk, especially with mainnet funds.
