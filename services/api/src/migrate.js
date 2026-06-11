// Mini migrator: applies unapplied .sql from db/migrations/ in order,
// tracking them in the schema_migrations table. Idempotent. Run in the api image
// (has mysql2 + access to internal-db): `docker compose run --rm api node src/migrate.js`.
//
// Note: DDL in MySQL triggers an implicit commit, so we don't wrap the migration
// in a transaction (it wouldn't roll back). One migration = one file, applied as a whole.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import mysql from 'mysql2/promise';
import { loadConfig } from './config.js';

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../db/migrations');

async function main() {
  const config = loadConfig();
  const conn = await mysql.createConnection({ ...config.mysql, multipleStatements: true });
  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         filename   VARCHAR(255) NOT NULL PRIMARY KEY,
         applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
       ) ENGINE=InnoDB`
    );
    const [appliedRows] = await conn.query('SELECT filename FROM schema_migrations');
    const applied = new Set(appliedRows.map((r) => r.filename));

    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    let n = 0;
    for (const f of files) {
      if (applied.has(f)) {
        console.log(`= ${f} (already applied)`);
        continue;
      }
      console.log(`+ applying ${f}`);
      const sql = await readFile(join(MIGRATIONS_DIR, f), 'utf8');
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [f]);
      n++;
    }
    console.log(`done: ${n} new migration(s) applied`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('migrate failed:', err.message);
  process.exit(1);
});
