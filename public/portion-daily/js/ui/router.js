// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — hash router. A screen is a plain object:
//
//   defineScreen('/today/:date?', {
//     title: 'Today' | (params, ctx) => string,
//     sub:   (params, ctx) => string            optional second line under the title
//     tab:   'today' | 'progress' | 'add' | 'coach' | 'more' | null
//     back:  false | true | '/more'             show Back; a path is the fallback when there is no history
//     chrome: true | false                      false hides the top bar and tab bar (first-run setup)
//     actions: (ctx, params) => Node[]          buttons at the right of the top bar
//     render:  (ctx, params, query) => Node     the screen body (required)
//     leave:   (ctx) => void                    optional clean-up (stop a camera, clear a timer)
//   })
//
// The current screen re-renders after every store update, except while the
// user is typing in it: then the refresh waits until the field loses focus.

import { clear, append, closeAllSheets } from './dom.js';

const routes = [];
let ctx = null;
let current = null;      // { route, params, query, path }
let pendingRefresh = false;
let depth = 0;           // in-app navigations made, so Back knows whether history is ours

export function defineScreen(pattern, screen) {
  const keys = [];
  const source = pattern
    .replace(/\/:(\w+)\?/g, (_, k) => { keys.push(k); return '(?:/([^/]+))?'; })
    .replace(/\/:(\w+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; });
  routes.push({ pattern, re: new RegExp(`^${source}/?$`), keys, screen });
}

function parseHash() {
  const raw = (location.hash || '').replace(/^#/, '') || '/today';
  const [path, qs = ''] = raw.split('?');
  const query = {};
  for (const [k, v] of new URLSearchParams(qs)) query[k] = v;
  return { path: path.startsWith('/') ? path : `/${path}`, query };
}

function match(path) {
  for (const route of routes) {
    const m = route.re.exec(path);
    if (!m) continue;
    const params = {};
    route.keys.forEach((k, i) => { if (m[i + 1] !== undefined) params[k] = decodeURIComponent(m[i + 1]); });
    return { route, params };
  }
  return null;
}

export function currentPath() {
  return current ? current.path : parseHash().path;
}

/** Go to a path such as '/add?meal=Lunch'. replace: true swaps the history entry. */
export function navigate(path, { replace = false } = {}) {
  const hash = `#${path}`;
  if (location.hash === hash) { render(true); return; }
  if (replace) {
    history.replaceState(null, '', hash);
    render(true);
  } else {
    depth += 1;
    location.hash = hash;
  }
}

/** Back one step, or to `fallback` when the app has no history of its own. */
export function back(fallback = '/today') {
  if (depth > 0) { depth -= 1; history.back(); }
  else navigate(fallback, { replace: true });
}

function typingInside(el) {
  const a = document.activeElement;
  if (!a || !el.contains(a)) return false;
  if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
  if (a.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'button', 'submit', 'range'].includes(a.type);
}

/** Re-render the current screen in place, keeping the scroll position. */
export function refresh({ force = false } = {}) {
  const main = document.getElementById('main');
  if (!current || !main) return;
  if (!force && typingInside(main)) { pendingRefresh = true; return; }
  pendingRefresh = false;
  // <main> is the part that scrolls (styles.css, "app frame").
  const y = main.scrollTop;
  paint();
  main.scrollTop = y;
}

function text(value, params) {
  return typeof value === 'function' ? value(params, ctx) : value || '';
}

// Emptying <main> takes the focused field with it, and a field that loses
// focus can fire its change handler, which updates the diary and asks for
// another paint in the middle of this one ("The node to be removed is no
// longer a child of this node", seen in the live check on Dec 15 2026). A
// paint asked for while one is running waits, and runs once it has finished.
let painting = false;
let paintAgain = false;
function paint() {
  if (painting) { paintAgain = true; return; }
  painting = true;
  try {
    paintNow();
  } finally {
    painting = false;
  }
  if (paintAgain) { paintAgain = false; paint(); }
}

function paintNow() {
  const { route, params, query } = current;
  const screen = route.screen;
  const main = document.getElementById('main');
  let node;
  try {
    node = screen.render(ctx, params, query);
  } catch (e) {
    console.error('Portion Daily: screen failed to render', route.pattern, e);
    node = errorCard(e);
  }
  clear(main);
  append(main, [node]);

  const title = text(screen.title, params) || 'Portion Daily';
  const sub = text(screen.sub, params);
  const titleEl = document.getElementById('top-title');
  clear(titleEl);
  titleEl.appendChild(document.createTextNode(title));
  if (sub) {
    const s = document.createElement('span');
    s.className = 'top-sub';
    s.textContent = sub;
    titleEl.appendChild(s);
  }
  document.title = `${title} — Portion Daily`;

  const backBtn = document.getElementById('top-back');
  backBtn.hidden = !screen.back;
  const actions = document.getElementById('top-actions');
  clear(actions);
  if (screen.actions) {
    try { append(actions, [screen.actions(ctx, params, query) || []]); } catch (e) { console.error('Portion Daily: screen actions failed', e); }
  }

  document.body.classList.toggle('no-chrome', screen.chrome === false);
  for (const tab of document.querySelectorAll('#tabbar .tab')) {
    if (tab.dataset.tab === screen.tab) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}

function errorCard(e) {
  const card = document.createElement('section');
  card.className = 'card';
  const h2 = document.createElement('h2');
  h2.className = 'card-title';
  h2.textContent = 'This screen hit a problem';
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = 'Your data is safe. Go back and try again; if it keeps happening, export your data from More → Data and email help@batesai.org.';
  const pre = document.createElement('p');
  pre.className = 'small muted';
  pre.textContent = String(e && e.message ? e.message : e);
  card.append(h2, p, pre);
  return card;
}

function render(isNavigation) {
  const { path, query } = parseHash();
  const found = match(path) || match('/today');
  if (!found) return;
  if (current && isNavigation && current.route.screen.leave) {
    try { current.route.screen.leave(ctx); } catch (e) { console.error('Portion Daily: leave failed', e); }
  }
  // A guard can send the user elsewhere (e.g. first-run setup).
  if (ctx.guard) {
    const redirect = ctx.guard(path, found.route.screen);
    if (redirect && redirect !== path) { navigate(redirect, { replace: true }); return; }
  }
  const sameScreen = current && current.path === path;
  current = { route: found.route, params: found.params, query, path };
  if (isNavigation) closeAllSheets();
  paint();
  if (isNavigation && !sameScreen) {
    const main = document.getElementById('main');
    if (main) { main.scrollTop = 0; main.focus({ preventScroll: true }); }
  }
}

/** Start routing. `context` is handed to every screen as ctx. */
export function start(context) {
  ctx = context;
  window.addEventListener('hashchange', () => render(true));
  document.getElementById('top-back').addEventListener('click', () => {
    const b = current && current.route.screen.back;
    back(typeof b === 'string' ? b : '/today');
  });
  document.getElementById('main').addEventListener('focusout', () => {
    if (!pendingRefresh) return;
    // Wait a tick: focus may be moving to another field in the same form.
    setTimeout(() => { if (pendingRefresh) refresh(); }, 60);
  });
  render(true);
}
