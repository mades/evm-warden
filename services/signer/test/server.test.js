import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transaction } from 'ethers';
import { encrypt } from '../src/crypto/aes-gcm.js';
import { EncryptedFileStore } from '../src/vault/encrypted-file.js';
import { makeHmacVerifier, signRequest } from '../src/auth.js';
import { buildServer } from '../src/server.js';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ANVIL = 'test test test test test test test test test test test junk';
const SECRET = 'server-test-hmac-secret';

let app;
let store;

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'srv-'));
  const masterKey = randomBytes(32);
  const p = join(dir, 'v.vault');
  await writeFile(p, encrypt(JSON.stringify({
    version: 1,
    tenants: { tenant_test: { mnemonic: ABANDON }, tenant_b: { mnemonic: ANVIL } },
  }), masterKey));
  store = new EncryptedFileStore({ vaultPath: p, masterKey });
  await store.load();
  app = buildServer({ store, verifyHmac: makeHmacVerifier({ secret: SECRET }), logger: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

function signed(url, payloadObj, { secret = SECRET } = {}) {
  const body = JSON.stringify(payloadObj);
  return {
    method: 'POST',
    url,
    headers: { 'content-type': 'application/json', ...signRequest(secret, body) },
    payload: body,
  };
}

describe('signer HTTP', () => {
  it('POST /derive → known test-vector address', async () => {
    const res = await app.inject(signed('/derive', { tenantId: 'tenant_test', index: 0 }));
    expect(res.statusCode).toBe(200);
    expect(res.json().address).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
    expect(res.json().publicKey).toMatch(/^0x[0-9a-fA-F]{66}$/);
  });

  it('tenant isolation: same index, different tenant → different address', async () => {
    const a = (await app.inject(signed('/derive', { tenantId: 'tenant_test', index: 0 }))).json().address;
    const b = (await app.inject(signed('/derive', { tenantId: 'tenant_b', index: 0 }))).json().address;
    expect(a).not.toBe(b);
    expect(b).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  });

  it('POST /derive without HMAC → 401', async () => {
    const res = await app.inject({
      method: 'POST', url: '/derive',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ tenantId: 'tenant_test', index: 0 }),
    });
    expect(res.statusCode).toBe(401);
  });

  it('POST /derive with wrong secret → 401', async () => {
    const res = await app.inject(signed('/derive', { tenantId: 'tenant_test', index: 0 }, { secret: 'nope' }));
    expect(res.statusCode).toBe(401);
  });

  it('POST /derive unknown tenant → 404', async () => {
    const res = await app.inject(signed('/derive', { tenantId: 'ghost', index: 0 }));
    expect(res.statusCode).toBe(404);
  });

  it('POST /sign → rawTransaction recovering correct from', async () => {
    const tx = {
      chainId: 11155111, nonce: 0, to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      value: '0', data: '0x', gasLimit: '21000',
      maxFeePerGas: '0x77359400', maxPriorityFeePerGas: '0x3b9aca00',
    };
    const res = await app.inject(signed('/sign', { tenantId: 'tenant_test', index: 0, tx }));
    expect(res.statusCode).toBe(200);
    const raw = res.json().rawTransaction;
    expect(Transaction.from(raw).from).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
  });

  it('POST /sign with bad tx → 400', async () => {
    const res = await app.inject(signed('/sign', { tenantId: 'tenant_test', index: 0, tx: { nonce: 1 } }));
    expect(res.statusCode).toBe(400);
  });

  it('GET /health is open and reports vault state', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', vaultLoaded: true, tenantsCount: 2 });
  });
});
