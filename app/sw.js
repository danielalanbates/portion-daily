// Portion Daily service worker — offline-first app shell. © All rights reserved, Daniel Alan Bates.
// Same-origin GETs only: stale-while-revalidate. Open Food Facts / provider requests are never touched or cached.
const VERSION = "pd-v0.2.0";
const SHELL = ["./", "index.html", "styles.css", "app.js", "core.js", "rules.js", "search.js", "trend.js", "store.js", "coach.js", "charts.js",
  "foods.json", "foods-usda.json", "manifest.webmanifest", "assets/icon.svg", "assets/icon-192.png", "assets/icon-512.png", "assets/logo.svg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
