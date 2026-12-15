// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — boot. Load the state, build the screen context, start the
// router, register the service worker. Screens live in js/ui/screens/ and
// register themselves through js/ui/screens/index.js.

import { loadState, createStore } from './core/store.js';
import { dayKey } from './core/dates.js';
import { APP_VERSION } from './core/schema.js';
import * as api from './core/api.js';
import { refreshShared } from './ui/verified.js';
import { foodLanguage } from './data/language.js';
import { derive, setSafetyFault } from './engine/derive.js';
import { tick } from './engine/keeper.js';
import { start, navigate, refresh, back, currentPath } from './ui/router.js';
import { toast, h, mount, chooseSheet } from './ui/dom.js';
import { createAccount, readAuthReturn, authReturnMessage } from './core/account.js';
import { registerScreens } from './ui/screens/index.js';
import { scheduleAlarms } from './ui/alarms.js';

/** Keep <html> and the pre-paint record in step with prefs.ui. */
export function applyUi(ui) {
  const root = document.documentElement;
  const dark = ui.theme === 'dark' || (ui.theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  if (ui.accent && ui.accent !== 'green') root.setAttribute('data-accent', ui.accent);
  else root.removeAttribute('data-accent');
  if (ui.largeText) root.setAttribute('data-large', '1');
  else root.removeAttribute('data-large');
  try {
    localStorage.setItem('portiondaily.ui', JSON.stringify({ theme: ui.theme, accent: ui.accent, largeText: !!ui.largeText }));
  } catch (e) { /* private mode */ }
}

async function boot() {
  let state;
  try {
    state = await loadState(new Date());
  } catch (e) {
    console.error('Portion Daily: could not load state', e);
    mount(document.getElementById('main'), h('section', { class: 'card' },
      h('h2', { class: 'card-title' }, 'Portion Daily could not open its data'),
      h('p', { class: 'muted' }, 'Reload the page. If this keeps happening, your browser may be blocking storage for this site.')));
    return;
  }
  const store = createStore(state);

  const ctx = {
    store,
    api,
    version: APP_VERSION,
    get state() { return store.state; },
    now: () => new Date(),
    /** Today's day key, honoring the user's start-of-day hour. */
    today: () => dayKey(new Date(), store.state.prefs.ui.dayStartHour),
    /** Trend weight, safety verdict, energy estimate, phase and today's targets (cached per state change). */
    derived: () => derive(store.state, dayKey(new Date(), store.state.prefs.ui.dayStartHour)),
    update: (fn, opts) => store.update(fn, opts),
    navigate,
    back,
    refresh,
    toast,
    currentPath,
    /** First-run setup comes before everything else. */
    guard: (path) => {
      const fresh = !store.state.meta.onboardedAt;
      if (fresh && !path.startsWith('/welcome') && !path.startsWith('/account')) return '/welcome';
      return null;
    },
  };

  // The keeper runs the parts of the plan that should not wait for a screen: safety monitors,
  // phase changes, the calorie figure in force, the weekly review. It runs after every change
  // (once per burst) and when the day rolls over. Its own writes do not trigger it again.
  let keeping = false;
  let queued = false;
  const upkeep = () => {
    if (keeping) return;
    keeping = true;
    let events = [];
    try {
      store.update((s) => { events = tick(s, ctx.today()); }, { silent: true, reason: 'quiet' });
    } catch (e) {
      // Rule S1: if the safety module fails, show no targets rather than stale ones.
      console.error('Portion Daily: upkeep failed', e);
      setSafetyFault(true);     // no targets, no chat, until the app is reloaded and the upkeep runs clean
      store.update((s) => { s.plan.committed = null; s.plan.pendingReview = null; }, { silent: true, reason: 'quiet' });
      events = [{ type: 'fault' }];
    }
    keeping = false;
    if (events.length) refresh();
  };
  const queueUpkeep = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; upkeep(); });
  };

  applyUi(store.state.prefs.ui);
  // Packaged-food search keeps to the person's language (data/language.js).
  api.setFoodLanguage(foodLanguage(store.state));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyUi(store.state.prefs.ui));
  store.subscribe((s, reason) => {
    applyUi(s.prefs.ui);
    api.setFoodLanguage(foodLanguage(s));
    upkeep();
    scheduleAlarms(ctx); // meal alarms (ui/alarms.js): cheap when nothing changed
    if (reason !== 'quiet') refresh();
  });
  ctx.upkeep = queueUpkeep;

  // The shared BatesAI sign-in (core/account.js). Signed out it does nothing.
  const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'unknown');
  ctx.account = createAccount({
    store,
    askWhich: ({ remote, local }) => chooseSheet({
      title: 'This device and your account both have a diary. Which should this device use?',
      options: [
        { value: 'remote', label: 'The diary in my BatesAI account', hint: `Last changed ${when(remote.doc && remote.doc.meta && remote.doc.meta.updatedAt)}. This device's copy is kept here and can be put back.` },
        { value: 'local', label: 'The diary on this device', hint: `Last changed ${when(local.meta.updatedAt)}. It replaces the account copy, which is kept here and can be put back.` },
      ],
    }),
    onStatus: () => { const p = currentPath(); if (p.startsWith('/more') || p.startsWith('/welcome') || p.startsWith('/account')) refresh({ force: true }); },
    notify: (what) => {
      if (what === 'pulled-newer') toast('Another device had newer changes, so this device now shows them. The copy that was here is kept under Backup and data.');
      else if (what === 'pulled') toast('Your diary is up to date from your BatesAI account.');
      if (currentPath().startsWith('/welcome') && store.state.meta.onboardedAt) navigate('/today', { replace: true });
    },
  });

  registerScreens(ctx);
  // A first save so a brand-new device id and migrated data are on disk; then the day's upkeep.
  store.update(() => {}, { silent: true });
  upkeep();
  start(ctx);
  scheduleAlarms(ctx);
  // Coming back from Google sign-in: say plainly whether it worked, then tidy the address bar.
  const authReturn = readAuthReturn(location.search);
  if (authReturn.kind) {
    try { const clean = new URL(location.href); clean.searchParams.delete('signed_in'); clean.searchParams.delete('error'); history.replaceState(history.state, '', clean.pathname + clean.search + clean.hash); } catch (e) { /* keep the address */ }
  }
  ctx.account.start()
    .catch((e) => console.warn('Portion Daily: account check failed', e))
    .then(() => { const msg = authReturnMessage(authReturn, ctx.account.status); if (msg) toast(msg, { ms: 6000 }); });

  // Tell once what came over from the v0.1 beta (core/beta.js).
  const bi = store.state.meta.betaImport;
  if (bi && !bi.told && (bi.days || bi.foods)) {
    const parts = [bi.days ? `${bi.days} day${bi.days === 1 ? '' : 's'} of your diary` : '', bi.foods ? `${bi.foods} of your foods` : ''].filter(Boolean);
    toast(`Brought over ${parts.join(' and ')} from the earlier beta.`);
    store.update((s) => { s.meta.betaImport.told = true; }, { silent: true });
  }

  // Foods this person offered to everyone: ask once, quietly, what became of them (ui/verified.js).
  setTimeout(() => { refreshShared(ctx).then((n) => { if (n) ctx.refresh(); }).catch(() => {}); }, 4000);

  // The day rolls over while the app is open: repaint when the tab comes back.
  let shownDay = ctx.today();
  // The page itself never scrolls (styles.css, "app frame"), but an iPhone
  // slides the whole page up to show a field above the keyboard and can leave
  // it there afterwards, with the bottom menu off its edge. Put it back once
  // no field is being typed in.
  const repin = () => setTimeout(() => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
    if (!typing && (window.scrollY || window.scrollX)) window.scrollTo(0, 0);
  }, 120);
  document.addEventListener('focusout', repin);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', repin);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { if (ctx.account.status.signedIn) ctx.account.syncNow(); return; }
    if (ctx.account.status.signedIn) ctx.account.syncNow();
    scheduleAlarms(ctx);
    const d = ctx.today();
    if (d !== shownDay) { shownDay = d; upkeep(); refresh({ force: true }); }
  });

  // Updates. A home screen app on an iPhone can stay open in the background
  // for days, so it never reloads by itself. Look for a new version whenever
  // the app comes back to the front (and at most every 30 minutes while open).
  // The new service worker takes over at once (skipWaiting + clients.claim in
  // sw.js); then the page reloads itself if it was in the background, or
  // shows a Reload button that stays until tapped. The diary is in
  // localStorage, so a reload loses nothing.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const hadController = !!navigator.serviceWorker.controller;
    let reloadOnShow = false;
    let lastCheck = Date.now();
    const offerReload = () => {
      if (document.visibilityState !== 'visible') { reloadOnShow = true; return; }
      toast('A new version of Portion Daily is ready.', { action: { label: 'Reload', run: () => location.reload() }, ms: 24 * 3600 * 1000 });
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) offerReload(); });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => { lastCheck = Date.now(); reg.update().catch(() => null); };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (reloadOnShow) { location.reload(); return; }
        check();
      });
      setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 30 * 60 * 1000) check(); }, 5 * 60 * 1000);
    }).catch((e) => console.warn('Portion Daily: service worker not registered', e));
  }

  // For the browser check and for support: a read-only peek at what is running.
  window.portionDaily = { version: APP_VERSION, ready: true, get state() { return store.state; }, store, today: () => ctx.today(), derived: () => ctx.derived() };
}

boot();
