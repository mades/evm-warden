#!/usr/bin/env bash
# Combined security gate: turns the threat model into a repeatable check.
# Static checks always run; live checks run only if the stack is up
# (`make start` + `make migrate` + `make seed-db`).
set -u
cd "$(dirname "$0")/.."

fail=0
pass() { echo "  PASS: $1"; }
bad()  { echo "  FAIL: $1"; fail=1; }
skip() { echo "  SKIP: $1"; }
sec()  { echo; echo "== $1 =="; }

API=${API_URL:-http://localhost:8080}
KEY_A=evk_dev_aaaa_00000000000000000000
KEY_B=evk_dev_bbbb_00000000000000000000

sec "git: no committed secrets"
# Real secret files under secrets/ and vault/ (except .example/.gitkeep/README)
# + any tracked *.hex/*.txt outside example. Script names like gen-secrets.mjs do not count.
under_secrets=$(git ls-files secrets/ vault/ 2>/dev/null | grep -vE '(\.example|\.gitkeep|README\.md)$' || true)
keyfiles=$(git ls-files 2>/dev/null | grep -E '\.(hex|txt)$' | grep -vE '\.example' || true)
hits=$(printf '%s\n%s\n' "$under_secrets" "$keyfiles" | grep -v '^[[:space:]]*$' || true)
[ -z "$hits" ] && pass "no secret files in git" || { bad "suspicious files in git:"; echo "$hits"; }

sec ".gitignore covers secrets/ and vault/"
git check-ignore -q secrets/vault_master_key.hex && pass "secrets/ is ignored" || bad "secrets/ is not ignored"
git check-ignore -q vault/mnemonics.vault && pass "vault/ is ignored" || bad "vault/ is not ignored"

sec "sources do not log secrets"
# Scope: the network-facing runtime services. The offline admin CLI (services/cli)
# intentionally prints a mnemonic/API key ONCE to the operator (tenant:add/export), by design.
if grep -rnE 'console\.[a-z]+\([^)]*(mnemonic|privateKey|masterKey|hmacSecret)' \
     services/signer/src services/api/src services/broadcaster/src 2>/dev/null; then
  bad "secret logging found"
else
  pass "no secret logging"
fi

sec "signer isolation from the internet"
if docker compose ps signer 2>/dev/null | grep -qiE 'running|healthy|up'; then
  ./scripts/check-isolation.sh >/dev/null 2>&1 && pass "signer has no internet" || bad "signer isolation broken"
else
  skip "signer not running"
fi

sec "api: auth / cross-tenant / rate-limit"
if curl -sf -o /dev/null "$API/health" 2>/dev/null; then
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/v1/addresses" -H content-type:application/json -d '{}')
  [ "$code" = 401 ] && pass "no X-API-Key → 401" || bad "expected 401, got $code"

  r=$(curl -s -X POST "$API/v1/addresses" -H "X-API-Key: $KEY_A" -H content-type:application/json -d '{}')
  addr=$(echo "$r" | sed -nE 's/.*"address":"([^"]+)".*/\1/p')
  if [ -n "$addr" ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' "$API/v1/addresses/$addr" -H "X-API-Key: $KEY_B")
    [ "$code" = 404 ] && pass "cross-tenant → 404" || bad "cross-tenant: expected 404, got $code"

    limit=$(curl -s -D - -o /dev/null "$API/v1/addresses/$addr" -H "X-API-Key: $KEY_A" \
            | awk 'tolower($1)=="x-ratelimit-limit:"{print $2}' | tr -d '\r')
    if [ -n "$limit" ]; then
      pass "rate-limit active (X-RateLimit-Limit=$limit)"
      got429=0
      for _ in $(seq 1 $((limit + 3))); do
        c=$(curl -s -o /dev/null -w '%{http_code}' "$API/v1/addresses/$addr" -H "X-API-Key: $KEY_A")
        [ "$c" = 429 ] && { got429=1; break; }
      done
      [ "$got429" = 1 ] && pass "burst → 429" || bad "burst did not produce 429"
    else
      bad "no X-RateLimit-Limit header"
    fi
  else
    skip "dev keys not seeded (make seed-db) — cross-tenant/rate-limit skipped"
  fi
else
  skip "api unreachable at $API (make start)"
fi

echo
if [ "$fail" = 0 ]; then echo "SECURITY CHECK: PASS"; exit 0; else echo "SECURITY CHECK: FAIL"; exit 1; fi
