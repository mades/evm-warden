# How to send a transaction

Step by step: what to call with the stack up in order to sign and send a tx to the network
(this is exactly how the real broadcast on Sepolia was done, block 11036273).

You need: the stack up with an RPC configured, and a tenant with a **funded** address.

```bash
# RPC for the broadcaster (in .env or exported before up):
#   RPC_URLS={"11155111":"https://ethereum-sepolia-rpc.publicnode.com"}
make start && make migrate
```

Variables for the examples:

```bash
API=http://localhost:8080
KEY=evk_dev_live_00000000000000000000                  # tenant API key
ADDR=0x52cdfbe47e2289a6adacbbd740ea348ed73b5a44         # sender address (also the recipient in a self-tx)
RPC=https://ethereum-sepolia-rpc.publicnode.com
```

---

## 1. Get the nonce, balance and gas

`nonce` is required and must match the network (it increases by 1 after each send).

```bash
rpc() { curl -s "$RPC" -H 'content-type:application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}" | sed -E 's/.*"result":"?([^",}]*)"?.*/\1/'; }

NONCE_HEX=$(rpc eth_getTransactionCount "[\"$ADDR\",\"latest\"]")
NONCE=$((NONCE_HEX))                                    # hex → dec
echo "nonce=$NONCE"
echo "balance(wei)=$(printf '%d' "$(rpc eth_getBalance "[\"$ADDR\",\"latest\"]")")"
echo "gasPrice(gwei)=$(( $(rpc eth_gasPrice "[]") / 1000000000 ))"
```

The balance must cover `gasLimit * maxFeePerGas` (+ value). For a simple transfer of
21000 gas at 3 gwei that is ~0.00006 ETH.

---

## 2. Sign and send

Set `maxFeePerGas` above the current `gasPrice` (for example 3 gwei = `0xB2D05E00`).
`value` is in wei (here 0 — a self-transfer).

```bash
curl -s -X POST "$API/v1/sign-and-broadcast" \
  -H "X-API-Key: $KEY" -H 'content-type: application/json' \
  -d "{
    \"address\": \"$ADDR\",
    \"tx\": {
      \"chainId\": 11155111,
      \"nonce\": $NONCE,
      \"to\": \"$ADDR\",
      \"value\": \"0\",
      \"gasLimit\": \"21000\",
      \"maxFeePerGas\": \"0xB2D05E00\",
      \"maxPriorityFeePerGas\": \"0x3B9ACA00\"
    }
  }"
# → {"txHash":"0x..."}
```

Errors: chain without an RPC → `503`; node rejected (nonce/funds/invalid tx) → `502`
with a `detail` field (text from the node); chainId not whitelisted → `400`; no key → `401`.

Alternative — sign only and broadcast yourself:

```bash
curl -s -X POST "$API/v1/sign" -H "X-API-Key: $KEY" -H 'content-type: application/json' \
  -d "{\"address\":\"$ADDR\",\"tx\":{...}}"
# → {"rawTransaction":"0x..."} → you submit it yourself via your own RPC
```

---

## 3. Confirm it landed in a block

```bash
TX=0x...   # txHash from step 2
rpc eth_getTransactionReceipt "[\"$TX\"]"   # empty = still in the mempool; object = in a block
# in the receipt: "status":"0x1" — success; "blockNumber" — the block number
```

Etherscan: `https://sepolia.etherscan.io/tx/<txHash>`.
Audit record: `SELECT * FROM sign_audit WHERE tx_hash='<txHash>';`.

---

## One-time: create a funded address

```bash
make tenant-add NAME="Live"                   # tenant + mnemonic (printed ONCE)
make apikey-create TENANT=tnt_... LABEL=live   # API key (ONCE)
curl -s -X POST "$API/v1/addresses" -H "X-API-Key: <evk_...>" \
  -H 'content-type: application/json' -d '{"label":"live"}'   # → {address, index:0}
```

Then fund the address (Sepolia faucet) → go to step 1. The mnemonic lives only in the
encrypted `vault/mnemonics.vault`. Tenant/key management — [operations.md](operations.md).
