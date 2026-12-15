// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — service worker. Every file of the app is downloaded when
// the worker installs, so the diary, the food table and the coach's language
// model all work offline from the first visit on. The API is never cached
// here (the Worker caches food lookups at the edge).
//
// CACHE and PRECACHE below are written by tools/portion-daily/build_precache.mjs
// (a unit test fails when they are stale): the cache name carries a
// fingerprint of every shipped file, so any change installs a fresh copy and
// removes the old one.
//
// Files are fetched network-first with the cache as the fallback, so a new
// release shows up on the next load, and an offline device still opens
// instantly. The large food table and the icons are cache-first.

const CACHE = 'portion-daily-v2.5.0-8d778a2cdb04';
const PRECACHE = [
  './',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon-maskable.svg',
  './icons/icon.svg',
  './icons/og.png',
  './icons/touch-icon-plate-120.png',
  './icons/touch-icon-plate-152.png',
  './icons/touch-icon-plate-167.png',
  './icons/touch-icon-plate-180.png',
  './index.html',
  './js/boot-theme.js',
  './js/coach/brain.js',
  './js/coach/chat.js',
  './js/coach/entities.js',
  './js/coach/features.js',
  './js/coach/gate.js',
  './js/coach/model.json',
  './js/coach/nlu.js',
  './js/coach/review-text.js',
  './js/coach/templates.js',
  './js/core/account.js',
  './js/core/api.js',
  './js/core/beta.js',
  './js/core/dates.js',
  './js/core/schema.js',
  './js/core/store.js',
  './js/data/brands.js',
  './js/data/foods-generic.json',
  './js/data/foods-micros.json',
  './js/data/foods.js',
  './js/data/language.js',
  './js/data/micros-meta.js',
  './js/data/micros.js',
  './js/data/packaged.js',
  './js/data/rule-words.js',
  './js/engine/alarms.js',
  './js/engine/balance.js',
  './js/engine/body.js',
  './js/engine/constants.js',
  './js/engine/derive.js',
  './js/engine/describe.js',
  './js/engine/energy.js',
  './js/engine/estimate.js',
  './js/engine/habits.js',
  './js/engine/insights.js',
  './js/engine/keeper.js',
  './js/engine/ladder.js',
  './js/engine/micros.js',
  './js/engine/money.js',
  './js/engine/motivation.js',
  './js/engine/nutrition.js',
  './js/engine/phases.js',
  './js/engine/planner.js',
  './js/engine/plates.js',
  './js/engine/report.js',
  './js/engine/review.js',
  './js/engine/rules.js',
  './js/engine/safety.js',
  './js/engine/targets.js',
  './js/engine/trend.js',
  './js/engine/units.js',
  './js/engine/verify.js',
  './js/engine/week.js',
  './js/main.js',
  './js/ui/account-summary.js',
  './js/ui/alarms.js',
  './js/ui/body-photo.js',
  './js/ui/body.js',
  './js/ui/charts.js',
  './js/ui/describe-sheet.js',
  './js/ui/dom.js',
  './js/ui/fmt.js',
  './js/ui/food-language.js',
  './js/ui/food-sheet.js',
  './js/ui/options.js',
  './js/ui/plan.js',
  './js/ui/plate-idea.js',
  './js/ui/quick-estimate.js',
  './js/ui/recipe-sheet.js',
  './js/ui/review.js',
  './js/ui/router.js',
  './js/ui/scanner.js',
  './js/ui/screens/account.js',
  './js/ui/screens/add.js',
  './js/ui/screens/coach.js',
  './js/ui/screens/index.js',
  './js/ui/screens/more-coach.js',
  './js/ui/screens/more-community.js',
  './js/ui/screens/more-food.js',
  './js/ui/screens/more-health.js',
  './js/ui/screens/more-motivation.js',
  './js/ui/screens/more-plan.js',
  './js/ui/screens/more.js',
  './js/ui/screens/progress.js',
  './js/ui/screens/today.js',
  './js/ui/screens/welcome.js',
  './js/ui/verified.js',
  './manifest.json',
  './styles.css',
  './vendor/html5-qrcode.min.js',
];
const CACHE_FIRST = [/\/js\/data\/.*\.json$/, /\/icons\//, /\/vendor\//];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // One file failing (a flaky connection) must not stop the install; it is fetched again when first used.
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('portion-daily-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (hit) return hit;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;         // Open Food Facts, the API on another host
  if (url.pathname.startsWith('/api/')) return;            // never cache the API
  const scope = new URL(self.registration.scope).pathname; // '/portion-daily/'
  if (!url.pathname.startsWith(scope)) return;
  // Home screen icons always come straight from the network, so "Add to Home Screen" never gets an old or missing one.
  if (/\/icons\/(?:touch-icon|apple-touch-icon)/.test(url.pathname)) return;
  if (CACHE_FIRST.some((re) => re.test(url.pathname))) event.respondWith(cacheFirst(request));
  else event.respondWith(networkFirst(request));
});

// Meal alarms (js/ui/alarms.js): a tap on the notification opens the app on
// the Add screen for that meal, reusing an open window when there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  const raw = event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : './';
  const target = new URL(raw, scope);
  const url = target.href.startsWith(scope) ? target.href : scope; // only ever open the app itself
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(scope) && 'focus' in c) return c.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w)).catch(() => self.clients.openWindow(url));
    }
    return self.clients.openWindow(url);
  }));
});
