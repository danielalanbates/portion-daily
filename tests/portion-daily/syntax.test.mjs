// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — every shipped module parses, and imports only files that exist.
// (The unit tests import the engine; this covers the UI modules they never load.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../public/portion-daily/', import.meta.url));
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'vendor' ? [] : walk(p);
    return p.endsWith('.js') ? [p] : [];
  });
}
const files = walk(root);

test('every module parses', () => {
  assert.ok(files.length > 30);
  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (e) {
      assert.fail(`${file.slice(root.length)}: ${String(e.stderr).split('\n').slice(0, 4).join(' ')}`);
    }
  }
});

test('every import points at a file that exists, and names it exports', () => {
  const exportsOf = new Map();
  const named = (src) => {
    const out = new Set();
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) out.add(m[1]);
    for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) out.add(n); }
    return out;
  };
  for (const file of files) exportsOf.set(file, named(readFileSync(file, 'utf8')));
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/import\s+(?:\*\s+as\s+\w+|\{([^}]*)\})\s+from\s+'([^']+)'/g)) {
      const target = resolve(dirname(file), m[2]);
      assert.ok(existsSync(target), `${file.slice(root.length)} imports missing file ${m[2]}`);
      if (!m[1] || !exportsOf.has(target)) continue;
      for (const part of m[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name) assert.ok(exportsOf.get(target).has(name), `${file.slice(root.length)} imports { ${name} } which ${m[2]} does not export`);
      }
    }
  }
});

test('the service worker and boot script parse', () => {
  for (const f of ['sw.js', 'js/boot-theme.js']) execFileSync(process.execPath, ['--check', join(root, f)], { stdio: 'pipe' });
});
