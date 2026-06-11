// mysql2/promise pool. uint256/bigint as strings, without precision loss.
import mysql from 'mysql2/promise';

export function createPool(cfg) {
  return mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    connectionLimit: 10,
    waitForConnections: true,
    queueLimit: 0,
    // return DECIMAL(78,0) and BIGINT as strings (uint256-safe).
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
}
