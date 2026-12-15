// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — persistence. The state document lives on this device:
// IndexedDB is the durable copy, localStorage is a synchronous mirror while
// the document is small enough (so nothing is lost if the tab closes right
// after a tap). Nothing here talks to the network.

import { migrate, looksLikeState, uid } from './schema.js';
import { readBeta, mergeBeta } from './beta.js';

const DB_NAME = 'portion-daily';
const DB_STORE = 'kv';
const DB_KEY = 'state';
export const LS_V2 = 'portiondaily.v2';
export const LS_V1 = 'portiondaily.v1';      // version-1 document: read once, never deleted by a migration
export const LS_V1_DEVICE = 'portiondaily.device';
const LS_MIRROR_LIMIT = 2_500_000;            // characters; beyond this only IndexedDB holds the state
const IDB_DEBOUNCE_MS = 400;

// ---- IndexedDB (promise wrappers; every failure resolves to null/false) ----

function openDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { resolve(null); return; }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

let dbPromise = null;
function db() {
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
}

async function idbGet(key) {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const req = d.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
}

async function idbPut(key, value) {
  const d = await db();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}

function lsGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}
function lsRemove(key) {
  try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
}
function parse(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

// ---- load ----

/**
 * Load the newest copy found on this device and return a valid current state.
 * Order: IndexedDB and the localStorage mirror (newer `meta.updatedAt` wins),
 * then a version-1 document, then a fresh state.
 */
export async function loadState(now = new Date()) {
  const fromIdb = await idbGet(DB_KEY);
  const fromLs = parse(lsGet(LS_V2));
  const stamp = (s) => (s && s.meta && typeof s.meta.updatedAt === 'string' ? s.meta.updatedAt : '');
  let raw = null;
  if (fromIdb && fromLs) raw = stamp(fromLs) > stamp(fromIdb) ? fromLs : fromIdb;
  else raw = fromIdb || fromLs;

  if (!raw) {
    const v1 = parse(lsGet(LS_V1));
    if (v1 && looksLikeState(v1)) {
      const state = migrate(v1, now);
      const oldDevice = lsGet(LS_V1_DEVICE);
      if (oldDevice && /^[0-9a-f-]{36}$/i.test(oldDevice)) state.meta.deviceId = oldDevice;
      return withBeta(state, now);
    }
  }
  return withBeta(migrate(raw, now), now);
}

/** Once per device: bring in diaries from the v0.1 beta (`pd.<name>.*` keys), if any. */
function withBeta(state, now) {
  if (state.meta.betaImportedAt) return state;
  let beta = null;
  try { beta = readBeta(typeof localStorage === 'undefined' ? null : localStorage); } catch (e) { beta = null; }
  if (!beta) return state;
  mergeBeta(state, beta, now);
  // Run the merged document back through migrate so every day has its full shape.
  return migrate(JSON.parse(JSON.stringify(state)), now);
}

// ---- the store ----

/**
 * A tiny observable store around one state document.
 *   store.state                      the live document (mutate only inside update)
 *   store.update(fn, { silent })     fn(state) mutates; persists; notifies subscribers
 *   store.subscribe(fn)              fn(state, reason) after every update; returns unsubscribe
 *   store.replace(next, reason)      swap the whole document (import, restore)
 *   store.flush()                    write to IndexedDB now (returns a promise)
 */
export function createStore(initial, { now = () => new Date() } = {}) {
  let state = initial;
  const subs = new Set();
  let timer = null;
  let dirty = false;

  function mirror() {
    // Synchronous copy; skipped once the document is too large for localStorage.
    let text;
    try { text = JSON.stringify(state); } catch (e) { return; }
    if (text.length <= LS_MIRROR_LIMIT) {
      if (!lsSet(LS_V2, text)) lsRemove(LS_V2);
    } else {
      lsRemove(LS_V2);
    }
  }

  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (!dirty) return true;
    dirty = false;
    const ok = await idbPut(DB_KEY, state);
    if (!ok) dirty = true;
    return ok;
  }

  function schedule() {
    dirty = true;
    if (timer) return;
    timer = setTimeout(flush, IDB_DEBOUNCE_MS);
  }

  function notify(reason) {
    for (const fn of [...subs]) {
      try { fn(state, reason); } catch (e) { console.error('Portion Daily: subscriber failed', e); }
    }
  }

  function commit(reason, silent) {
    state.meta.updatedAt = now().toISOString();
    mirror();
    schedule();
    if (!silent) notify(reason);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { flush(); });
  }

  return {
    get state() { return state; },
    update(fn, { silent = false, reason = 'update' } = {}) {
      fn(state);
      commit(reason, silent);
    },
    replace(next, reason = 'replace') {
      state = next;
      commit(reason, false);
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    flush,
  };
}

// ---- the copy an account sync replaced (core/account.js) ----

const PREVIOUS_KEY = 'account-previous';

/** Keep the copy that lost an account sync, so it can be put back. { savedAt, why, doc } */
export async function savePrevious(doc, why, now = new Date()) {
  return idbPut(PREVIOUS_KEY, { savedAt: now.toISOString(), why: String(why || ''), doc });
}

/** The kept copy, or null. */
export async function loadPrevious() {
  const v = await idbGet(PREVIOUS_KEY);
  return v && v.doc ? v : null;
}

// ---- erase, export, import ----

/** Remove every trace of Portion Daily from this device (state, mirror, version-1 copy, caches are the caller's job). */
export async function eraseAll() {
  lsRemove(LS_V2);
  lsRemove(LS_V1);
  lsRemove(LS_V1_DEVICE);
  const d = await db();
  if (d) d.close();
  dbPromise = null;
  await new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(); return; }
    let req;
    try { req = indexedDB.deleteDatabase(DB_NAME); } catch (e) { resolve(); return; }
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export function exportJSON(state) {
  return JSON.stringify(state, null, 2);
}

function csvCell(v) {
  const s = String(v ?? '');
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The food log as CSV: one row per entry, values as eaten. */
export function exportCSV(state) {
  const head = ['date', 'meal', 'food', 'brand', 'grams', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg', 'source'];
  const rows = [head.join(',')];
  for (const date of Object.keys(state.days).sort()) {
    for (const e of state.days[date].entries) {
      const f = e.grams / 100;
      const p = e.per100 || {};
      const v = (k, places = 1) => (Number.isFinite(p[k]) ? (Math.round(p[k] * f * 10 ** places) / 10 ** places) : '');
      rows.push([date, e.meal, e.name, e.brand, e.grams, v('kcal', 0), v('protein'), v('fat'), v('carbs'), v('fiber'), v('sugar'), v('satFat'), v('sodiumMg', 0), e.source].map(csvCell).join(','));
    }
  }
  return rows.join('\n');
}

/** Body check-ins as CSV: the waist, a measured body fat, and the waist-to-height ratio of a photo check-in. */
export function exportBodyCSV(state) {
  const rows = ['date,waist_cm,body_fat_pct,photo_waist_to_height'];
  for (const b of state.body || []) rows.push([b.date, b.waistCm ?? '', b.bodyFatPct ?? '', b.photoWhtr ?? ''].map(csvCell).join(','));
  return rows.join('\n');
}

/** Weigh-ins as CSV (kg). */
export function exportWeightsCSV(state) {
  const rows = ['date,weight_kg,waist_cm,body_fat_pct,note'];
  for (const w of state.weights) rows.push([w.date, w.kg, w.waistCm ?? '', w.bodyFatPct ?? '', w.note ?? ''].map(csvCell).join(','));
  return rows.join('\n');
}

/** Parse a backup file. Returns a valid state, or throws Error('not-a-backup'). */
export function importJSON(text, now = new Date()) {
  const raw = parse(text);
  if (!looksLikeState(raw)) throw new Error('not-a-backup');
  const state = migrate(raw, now);
  if (!state.meta.deviceId) state.meta.deviceId = uid();
  return state;
}

export function download(filename, text, mime = 'application/octet-stream') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
