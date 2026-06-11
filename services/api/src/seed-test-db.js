// DEV-ONLY: create test tenants (matching the vault: seed-test-vault.mjs)
// + API keys. Idempotent (ON DUPLICATE KEY). Full key issuance is the
// admin CLI. Run in the api image: `docker compose run --rm api node src/seed-test-db.js`.
import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import { loadConfig } from './config.js';

// Fixed dev keys (NOT for prod) — so acceptance tests are reproducible.
const TENANTS = [
  { id: 'tenant_test', name: 'Test',     key: 'evk_dev_test_00000000000000000000' },
  { id: 'tenant_a',    name: 'Tenant A', key: 'evk_dev_aaaa_00000000000000000000' },
  { id: 'tenant_b',    name: 'Tenant B', key: 'evk_dev_bbbb_00000000000000000000' },
];

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

async function main() {
  const config = loadConfig();
  const conn = await mysql.createConnection(config.mysql);
  try {
    for (const t of TENANTS) {
      await conn.query(
        "INSERT INTO tenants (id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)",
        [t.id, t.name]
      );
      await conn.query(
        "INSERT INTO tenant_counters (tenant_id, next_index) VALUES (?, 0) ON DUPLICATE KEY UPDATE tenant_id = tenant_id",
        [t.id]
      );
      await conn.query(
        "INSERT INTO api_keys (key_hash, tenant_id, label, status) VALUES (?, ?, 'dev', 'active') ON DUPLICATE KEY UPDATE status = 'active'",
        [sha256(t.key), t.id]
      );
    }
    console.log('seeded tenants + api keys (DEV). Raw API keys (shown once):');
    for (const t of TENANTS) console.log(`  ${t.id}: ${t.key}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('seed-test-db failed:', err.message);
  process.exit(1);
});
