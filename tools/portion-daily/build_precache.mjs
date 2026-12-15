// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — stamp the service worker with the list of files to keep
// for offline use, and with a fingerprint of their contents.
//
//   node tools/portion-daily/build_precache.mjs           rewrite public/portion-daily/sw.js
//   node tools/portion-daily/build_precache.mjs --check   exit 1 if sw.js is out of date (used by a unit test)
//
// A browser installs a new service worker only when sw.js itself changes, so
// the fingerprint is written into it: any change to any shipped file gives a
// new cache name, a fresh download of the app, and removal of the old cache.
// Run it after changing anything under public/portion-daily/.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../public/portion-daily/', import.meta.url));
const SW = join(root, 'sw.js');
const SKIP = new Set(['sw.js']);

function walk(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    if (name.startsWith('.')) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export function build() {
  const files = walk(root).map((p) => relative(root, p).split('\\').join('/')).filter((f) => !SKIP.has(f));
  const hash = createHash('sha256');
  for (const f of files) { hash.update(`${f}\0`); hash.update(readFileSync(join(root, f))); }
  const print = hash.digest('hex').slice(0, 12);
  const version = /APP_VERSION = '([^']+)'/.exec(readFileSync(join(root, 'js/core/schema.js'), 'utf8'))[1];
  const sw = readFileSync(SW, 'utf8');
  const list = ['./', ...files.map((f) => `./${f}`)];
  const next = sw
    .replace(/const CACHE = '[^']*';/, `const CACHE = 'portion-daily-v${version}-${print}';`)
    .replace(/const PRECACHE = \[[\s\S]*?\];/, `const PRECACHE = [\n${list.map((f) => `  '${f}',`).join('\n')}\n];`);
  return { sw, next, files: list, version, print };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { sw, next, files, version, print } = build();
  if (process.argv.includes('--check')) {
    if (sw !== next) { console.error('public/portion-daily/sw.js is out of date: run node tools/portion-daily/build_precache.mjs'); process.exit(1); }
    console.log(`sw.js is up to date (v${version}, ${print}, ${files.length} files)`);
  } else {
    if (sw !== next) writeFileSync(SW, next);
    console.log(`${sw !== next ? 'wrote' : 'unchanged'} sw.js: v${version}, ${print}, ${files.length} files`);
  }
}
