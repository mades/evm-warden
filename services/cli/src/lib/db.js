// CLI DB operations (tenant/key management). Public data only.
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';

export async function connect(cfg) {
  const password = (await readFile(cfg.passwordPath, 'utf8')).trim();
  return mysql.createConnection({
    host: cfg.host, port: cfg.port, user: cfg.user, password, database: cfg.database,
  });
}

export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

// evk_ + 32 random bytes (base64url) — the prefix helps secret scanners (ADR-005).
export const genApiKey = () => `evk_${randomBytes(32).toString('base64url')}`;

// tnt_ + 16 hex — a stable id across environments (not AUTO_INCREMENT).
export const genTenantId = () => `tnt_${randomBytes(8).toString('hex')}`;
