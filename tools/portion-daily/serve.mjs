// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — a small static server for local checks. It serves the
// repo's public/ folder the way Cloudflare Pages does for /portion-daily/
// (directory index, 404 for missing files, correct MIME types, no caching)
// and sends the same security headers as public/_headers.
//
//   node tools/portion-daily/serve.mjs 8788
//   open http://127.0.0.1:8788/portion-daily/

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../public/', import.meta.url)));
const PORT = Number(process.argv[2]) || 8788;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};

// Keep in step with the /portion-daily/* block of public/_headers.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob: https://images.openfoodfacts.org",
  "connect-src 'self' https://batesai.org https://world.openfoodfacts.org https://search.openfoodfacts.org",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    let file = join(ROOT, rel);
    if (file !== ROOT && !file.startsWith(ROOT + sep)) { res.writeHead(403).end('forbidden'); return; }
    let info = await stat(file).catch(() => null);
    if (info && info.isDirectory()) {
      if (!url.pathname.endsWith('/')) { res.writeHead(308, { Location: `${url.pathname}/${url.search}` }).end(); return; }
      file = join(file, 'index.html');
      info = await stat(file).catch(() => null);
    }
    if (!info || !info.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 not found'); return; }
    const body = await readFile(file);
    const headers = {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    };
    if (url.pathname.startsWith('/portion-daily/')) {
      headers['Content-Security-Policy'] = CSP;
      headers['Permissions-Policy'] = 'camera=(self), microphone=(), geolocation=()';
    }
    res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('500');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Portion Daily: http://127.0.0.1:${PORT}/portion-daily/`);
});
