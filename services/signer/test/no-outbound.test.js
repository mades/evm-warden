// Static isolation guarantee: the signer code contains no outbound network
// calls and does not log secrets. Duplicates the eslint rule, but is self-contained
// (runs in any CI without installing eslint).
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

describe('signer isolation (static)', () => {
  it('no source file makes outbound HTTP', async () => {
    for (const f of await walk(SRC)) {
      const s = await readFile(f, 'utf8');
      expect(s, `${f}: must not call fetch()`).not.toMatch(/\bfetch\s*\(/);
      expect(s, `${f}: must not import an HTTP client`).not.toMatch(
        /from\s+['"](axios|node-fetch|undici|got|superagent|request|node:https?|https?)['"]/
      );
      expect(s, `${f}: must not require an HTTP client`).not.toMatch(
        /require\(\s*['"](axios|node-fetch|undici|node:?https?)['"]\s*\)/
      );
    }
  });

  it('no source file logs secrets', async () => {
    for (const f of await walk(SRC)) {
      const s = await readFile(f, 'utf8');
      expect(s, `${f}: must not log secrets`).not.toMatch(
        /console\.\w+\([^)]*\b(mnemonic|privateKey|masterKey|hmacSecret)\b/i
      );
    }
  });
});
