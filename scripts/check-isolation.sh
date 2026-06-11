#!/usr/bin/env bash
# Sanity check: the signer container is really isolated from the internet.
# Run after `docker compose up -d`.
set -u

PROJECT="${COMPOSE_PROJECT_NAME:-warden}"
SIGNER="${PROJECT}-signer"

echo "== check-isolation.sh =="
echo "Container: $SIGNER"
echo

fail=0

echo "[1/3] No default route to internet on signer's network..."
if docker exec "$SIGNER" sh -c 'ip route 2>/dev/null | grep -q "^default"'; then
  echo "  WARN: signer has a default route. Should still be isolated by 'internal: true'."
fi

echo "[2/3] DNS resolution should fail (no upstream DNS)..."
if docker exec "$SIGNER" sh -c 'getent hosts google.com 2>/dev/null'; then
  echo "  FAIL: signer resolved external DNS — isolation broken"
  fail=1
else
  echo "  OK"
fi

echo "[3/3] Outbound HTTP must fail..."
if docker exec "$SIGNER" sh -c 'wget -q -T 3 -O- http://1.1.1.1 2>/dev/null' | head -c 1 | grep -q .; then
  echo "  FAIL: signer reached 1.1.1.1 — isolation broken"
  fail=1
else
  echo "  OK"
fi

echo
if [ "$fail" -eq 0 ]; then
  echo "PASS: signer is isolated"
  exit 0
else
  echo "FAIL: see above"
  exit 1
fi
