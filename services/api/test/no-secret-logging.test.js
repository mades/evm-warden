// Static guard: api code does not log secrets / API keys (parity with signer).
import { describe, it, expect } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

describe('api secret logging guard', () => {
  it('no source file logs secrets / api keys', async () => {
    for (const f of await walk(SRC)) {
      // seed-test-db.js intentionally prints dev keys once — it is a dev tool.
      if (f.endsWith('seed-test-db.js')) continue;
      const s = await readFile(f, 'utf8');
      expect(s, `${f}: must not log secrets`).not.toMatch(
        /console\.\w+\([^)]*\b(mnemonic|privateKey|masterKey|hmacSecret|apiKey|password|rawKey)\b/i
      );
    }
  });
});
