// /health — open, checks the DB and signer. Always 200 + subsystem statuses
// (the compose healthcheck treats HTTP 200 as healthy).
export function healthRoutes(app, { pool, signerUrl }) {
  app.get('/health', async () => {
    const [db, signer] = await Promise.all([pingDb(pool), pingSigner(signerUrl)]);
    return { status: 'ok', db, signer };
  });
}

async function pingDb(pool) {
  try { await pool.query('SELECT 1'); return true; } catch { return false; }
}

async function pingSigner(url) {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch { return false; }
}
