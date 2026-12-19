// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the only module that talks to the network. Packaged-food
// searches ask two sources side by side: the manufacturers' own labels (USDA
// Branded Foods, a static index on the app's server: data/brands.js) and Open
// Food Facts directly (falling back to the app's own Worker); results are
// cached on the device a week. A barcode is looked up in the label index
// first, then the Worker, then Open Food Facts. Backup, community and cloud-AI calls are made
// only after the user has switched that feature on (callers check the pref).

import { offQueries, rankPackaged, dedupe, coverage } from '../data/packaged.js';
import { searchRestaurants } from '../data/restaurants.js';
import { nameIn, nameFits, cleanFoodLanguage } from '../data/language.js';
import { BRANDS, createBrandIndex } from '../data/brands.js';

const SAME_ORIGIN_HOSTS = new Set(['batesai.org', 'www.batesai.org']);
const API = (typeof location !== 'undefined' && SAME_ORIGIN_HOSTS.has(location.hostname))
  ? '/api/portion'
  : 'https://batesai.org/api/portion';

const OFF_SEARCH = 'https://search.openfoodfacts.org/search';
const OFF_PRODUCT = 'https://world.openfoodfacts.org/api/v2/product';
const OFF_FIELDS = 'code,product_name,product_name_en,brands,nutriments,ingredients_text,categories,serving_size,serving_quantity,serving_quantity_unit,product_quantity_unit,product_quantity';
// Text search asks for fewer fields: on Dec 14 2026 search.openfoodfacts.org
// answered 500 for some queries whenever product_quantity_unit was asked for
// (e.g. "ben OR jerry OR phish OR food OR non OR dairy"). OFF_SEARCH_MIN is
// the retry when even these fail.
const OFF_SEARCH_FIELDS = 'code,product_name,product_name_en,brands,nutriments,ingredients_text,categories,serving_size,serving_quantity,serving_quantity_unit';
const OFF_SEARCH_MIN = 'code,product_name,brands,nutriments,serving_size,serving_quantity';

// The language packaged-food names must be in (data/language.js). main.js
// keeps it in step with prefs.foodLanguage. Search results without a name in
// it are left out; a scanned barcode is always shown (the person is holding
// it), named in this language when the database has that name.
let LANG = 'en';
export function setFoodLanguage(code) { LANG = cleanFoodLanguage(code) || 'en'; }
export function getFoodLanguage() { return LANG; }
const langFields = () => `lang,lc,product_name_${LANG}${LANG === 'en' ? '' : ',product_name_en'}`;

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function withTimeout(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

async function request(path, { method = 'GET', body = null, timeout = 10000 } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: withTimeout(timeout),
    });
  } catch (e) {
    throw new ApiError('offline', 0);
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) throw new ApiError((data && data.error) || `HTTP ${res.status}`, res.status);
  return data;
}

// ---- foods ----

// U.S. label data (USDA Branded Foods): small static files under
// /brands/<version>/. A missing file is an ordinary answer ("no such word");
// only a network failure throws.
const labels = createBrandIndex({
  fetchJson: async (path) => {
    let res;
    try {
      res = await fetch(`${API}/brands/${BRANDS.VERSION}/${path}`, { signal: withTimeout(8000) });
    } catch (e) {
      throw new ApiError('offline', 0);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new ApiError('label index', res.status);
    return res.json();
  },
});
// Label names are in English, so a search in another language leaves them out.
const labelSearch = (query) => (LANG === 'en' ? labels.search(query).catch(() => []) : Promise.resolve([]));
const soon = (promise, ms, otherwise) => {
  let timer = null;
  return Promise.race([promise, new Promise((done) => { timer = setTimeout(() => done(otherwise), ms); })]).finally(() => clearTimeout(timer));
};

const n = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

/** Direct Open Food Facts record -> Food (the Worker does the same, more carefully). */
/**
 * First brand of an Open Food Facts product, readable. Search results often
 * carry a tag ("xx:ben-jerry-s"), which becomes "Ben Jerry's".
 */
export function brandName(brands) {
  let b = String(Array.isArray(brands) ? brands[0] || '' : String(brands || '').split(',')[0]).replace(/^[a-z]{2,3}:/i, '').trim();
  if (/^[a-z0-9-]+$/.test(b) && b.includes('-')) {
    b = b.replace(/-s(?=-|$)/g, "'s").split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  }
  return b.replace(/\s+/g, ' ');
}

/**
 * A packaged food is a unit: when the database gives the size of the whole
 * package (a 45 g bar, a 330 ml can) and it is not already the serving, "1
 * package" is offered as an amount, so the product can be logged by the count
 * and not only by weight (rule J21). Bulk packs over 1 kg are left out.
 */
export function packagePortions(portions, packageSize, unit = 'g', kcal100 = null) {
  const size = Number(packageSize);
  if (!(size >= 5 && size <= 1000)) return portions;
  if (portions.some((p) => Math.abs(p.grams - size) <= Math.max(1, size * 0.03))) return portions;
  // A food's first portion is the amount the app opens on. With no serving
  // on record the package would be it, so it is offered only when it could be
  // one sitting: a 45 g bar or a 330 ml can, not a 400 g jar (v2.5.0).
  if (!portions.length && !oneSitting(size, kcal100)) return portions;
  return [...portions, { label: `1 package (${Math.round(size * 10) / 10} ${unit})`, grams: size }];
}

/** Could a whole package of this size be eaten or drunk at one sitting? At most 600 g or ml and 800 kcal. */
export function oneSitting(size, kcal100) {
  return size <= 600 && (!Number.isFinite(kcal100) || (kcal100 * size) / 100 <= 800);
}

function offToFood(p, { anyLanguage = false } = {}) {
  if (!p) return null;
  const name = nameIn(p, LANG) || (anyLanguage ? String(p.product_name_en || p.product_name || '').trim() : '');
  const nu = p.nutriments || {};
  let kcal = n(nu['energy-kcal_100g']);
  if (kcal === null && n(nu.energy_100g) !== null) kcal = n(nu.energy_100g) / 4.184;
  if (!name || kcal === null || kcal > 950) return null;
  const code = String(p.code || '').replace(/\D/g, '');
  const brand = brandName(p.brands);
  const cats = (Array.isArray(p.categories) ? p.categories : String(p.categories || '').split(','))
    .map((c) => String(c).replace(/^[a-z]{2,3}:/i, '').replace(/-/g, ' ').trim()).filter(Boolean).join(', ');
  const per100 = { kcal: Math.round(kcal), protein: n(nu.proteins_100g) ?? 0, fat: n(nu.fat_100g) ?? 0, carbs: n(nu.carbohydrates_100g) ?? 0 };
  if (n(nu.fiber_100g) !== null) per100.fiber = n(nu.fiber_100g);
  if (n(nu.sugars_100g) !== null) per100.sugar = n(nu.sugars_100g);
  if (n(nu['saturated-fat_100g']) !== null) per100.satFat = n(nu['saturated-fat_100g']);
  if (n(nu.sodium_100g) !== null) per100.sodiumMg = Math.round(n(nu.sodium_100g) * 1000);
  const grams = n(p.serving_quantity);
  const liquidUnit = ['ml', 'l', 'cl'].includes(String(p.serving_quantity_unit || p.product_quantity_unit || '').toLowerCase());
  return {
    id: code ? `off:${code}` : null, code: code || null, name: name.slice(0, 120), brand: brand.slice(0, 60), source: 'off', per100,
    portions: packagePortions(grams && grams > 0 && grams <= 2000 ? [{ label: String(p.serving_size || `1 serving (${grams} g)`).slice(0, 40), grams }] : [], n(p.product_quantity), liquidUnit ? 'ml' : 'g', kcal),
    liquid: ['ml', 'l', 'cl'].includes(String(p.serving_quantity_unit || p.product_quantity_unit || '').toLowerCase())
      || /\d\s*(ml|cl|l)\b/i.test(String(p.serving_size || '')),
    ingredients: String(p.ingredients_text || '').slice(0, 1500), categories: cats.slice(0, 600),
  };
}

/** Drop the null nutrient fields and version-1 aliases a Worker result carries. */
function tidy(food) {
  if (!food || !food.per100) return null;
  const per100 = {};
  for (const [k, v] of Object.entries(food.per100)) if (v !== null && v !== undefined) per100[k] = v;
  for (const k of ['kcal', 'protein', 'fat', 'carbs']) if (!Number.isFinite(per100[k])) per100[k] = 0;
  return {
    id: food.id || null, code: food.code || null, name: food.name, brand: food.brand || '', source: food.source || 'off', per100,
    portions: Array.isArray(food.portions) ? food.portions : [], liquid: !!food.liquid,
    ingredients: food.ingredients || '', categories: food.categories || '', image: food.image || null,
    ...(food.source === 'checked' && food.check ? { check: { method: String(food.check.method || ''), on: String(food.check.on || '') } } : {}),
  };
}

// ---- verified foods (SCIENCE.md rules Q1–Q8; Worker src/checked.js) ----

/** Foods that passed the review, by words. Never throws: an older server or no network is "none". */
export async function searchChecked(query) {
  if (String(query || '').trim().length < 3) return [];
  try {
    const data = await request(`/foods/checked?q=${encodeURIComponent(String(query).slice(0, 80))}`, { timeout: 4000 });
    return (data && Array.isArray(data.results) ? data.results : []).map(tidy).filter((f) => f && f.source === 'checked' && nameFits(f.name, LANG));
  } catch (e) {
    return [];
  }
}

/** The verified food for a barcode, or null. Never throws. */
export async function lookupChecked(code) {
  try {
    const data = await request(`/foods/checked/${String(code).replace(/\D/g, '')}`, { timeout: 4000 });
    const food = data && data.food ? tidy(data.food) : null;
    return food && food.source === 'checked' ? food : null;
  } catch (e) {
    return null;
  }
}

/**
 * Offer a packaged food to everyone. It is checked first and shown to nobody
 * until it passes: { state: 'approved' | 'pending' | 'rejected', reason, food }.
 * `photo` is an optional small JPEG data URL of the nutrition label; the
 * server reads the numbers off it and does not keep it.
 */
export function submitFood(deviceId, food, photo = null) {
  const body = { device: deviceId, food: { name: food.name, brand: food.brand, code: food.code || String(food.id || '').replace(/^off:/, ''), per100: food.per100, portions: food.portions, liquid: !!food.liquid, ingredients: food.ingredients || '' } };
  if (photo) body.photo = photo;
  return request('/foods/submit', { method: 'POST', body, timeout: 40000 });
}

/** What became of the foods this device offered: [{ id, code, name, state, reason, on }]. */
export async function mySubmissions(deviceId) {
  const data = await request(`/foods/mine?device=${encodeURIComponent(deviceId)}`, { timeout: 8000 });
  return data && Array.isArray(data.items) ? data.items : [];
}

// Packaged results are kept on this device for a week, so the same search
// is instant the second time and works with a weak connection. v3 (Dec 14
// 2026): an entry also keeps the products found without label numbers (b);
// v2 dropped them, so a repeated search lost its "Add from label" row.
const PACKAGED_CACHE_KEY = 'pd-packaged-cache-v4';   // v4 (Dec 15 2026): results include U.S. label data
const PACKAGED_CACHE_DAYS = 7;
const PACKAGED_CACHE_MAX = 60;

function cacheRead(key) {
  try {
    const all = JSON.parse(globalThis.localStorage.getItem(PACKAGED_CACHE_KEY) || '{}');
    const hit = all[key];
    if (hit && Date.now() - hit.t < PACKAGED_CACHE_DAYS * 86400000 && Array.isArray(hit.r)) return { results: hit.r, bare: Array.isArray(hit.b) ? hit.b : [] };
  } catch (e) { /* no storage */ }
  return null;
}

function cacheWrite(key, results, bareOnes = []) {
  try {
    for (const old of ['pd-packaged-cache-v2', 'pd-packaged-cache-v3']) if (globalThis.localStorage.getItem(old)) globalThis.localStorage.removeItem(old);
    const all = JSON.parse(globalThis.localStorage.getItem(PACKAGED_CACHE_KEY) || '{}');
    all[key] = { t: Date.now(), r: results.slice(0, 30), b: bareOnes.slice(0, 3) };
    const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
    for (const k of keys.slice(PACKAGED_CACHE_MAX)) delete all[k];
    globalThis.localStorage.setItem(PACKAGED_CACHE_KEY, JSON.stringify(all));
  } catch (e) { /* full or no storage: skip the cache */ }
}

async function offDirect(q, page, timeout, sink = null) {
  const ask = (fields) => fetch(`${OFF_SEARCH}?q=${encodeURIComponent(q)}&langs=${LANG}&page_size=30&page=${page}&fields=${fields},${langFields()}`, { signal: withTimeout(timeout) });
  let res;
  try {
    res = await ask(OFF_SEARCH_FIELDS);
  } catch (e) {
    // A request that ran out of time is not asked again (the search as a whole
    // has a deadline). Any other throw is usually OFF's 500 answer, which has
    // no CORS header and so reaches a browser as a network error: treat it
    // like a 500.
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new ApiError('timeout', 0);
    res = null;
  }
  // A server error is often one bad field on one product: ask again with the bare minimum.
  if (!res || res.status >= 500) {
    try { res = await ask(OFF_SEARCH_MIN); } catch (e) { throw new ApiError('offline', 0); }
  }
  if (!res.ok) throw new ApiError('search failed', res.status);
  const data = await res.json();
  const hits = data.hits || data.products || [];
  if (sink) for (const p of hits) if (!offToFood(p) && nameIn(p, LANG)) sink.push(bare(p));
  return hits.map(offToFood).filter(Boolean);
}

/** Name, brand and barcode of a product that has no label numbers in Open Food Facts. */
function bare(p) {
  const brand = brandName(p.brands);
  return { name: nameIn(p, LANG).slice(0, 120), brand: brand.slice(0, 60), code: String(p.code || '').replace(/\D/g, '') || null };
}

// Products the last searches found without label numbers, by query words.
// Session only: the screen offers "Add from label" for them (Create food,
// prefilled with the name, brand and barcode).
const noLabelSeen = new Map();

/** Products a packaged search found that have no label numbers, best match first. */
export function packagedNoLabel(query) {
  const qs = offQueries(query);
  return (qs && noLabelSeen.get(qs.words.join(' '))) || [];
}

/**
 * Packaged-food search (Open Food Facts). Resolves [] when nothing matches;
 * throws ApiError('offline') with no network and ApiError('unavailable') when
 * the database errors and nothing else answers (the screen says so instead of
 * "no matches"). Brand names, apostrophes,
 * ampersands and hyphens work: see data/packaged.js for why and how.
 */
export async function searchPackaged(query, page = 1, { timeout = 8000 } = {}) {
  const qs = offQueries(query);
  if (!qs) return [];
  const key = `${LANG}|${qs.words.join(' ')}|${page}`;
  const cached = cacheRead(key);
  if (cached && (cached.results.length || cached.bare.length)) {
    noLabelSeen.set(qs.words.join(' '), cached.bare);
    return rankPackaged(cached.results, query);
  }
  // The manufacturers' labels are asked at the same time (first page only).
  const fromLabels = page === 1 ? labelSearch(query) : Promise.resolve([]);
  // So are the foods that passed the app's own review (rules Q1–Q8).
  const fromChecked = page === 1 ? searchChecked(qs.words.join(' ')) : Promise.resolve([]);
  // And the reviewed restaurant dishes bundled with the app (data/restaurants.js):
  // the only source that holds menu items, and it works offline.
  const fromRestaurants = page === 1 ? searchRestaurants(qs.words.join(' ')) : [];
  // Several short searches asked side by side (see offQueries), so one slow
  // or failing request never hides the others' results.
  const bareOnes = [];
  // Whatever has answered by the deadline is used; a slow query never holds
  // the others back (Describe looks up several items at once).
  const answers = qs.all.map(() => ({ status: 'pending' }));
  const settled = Promise.all(qs.all.map((one, i) => offDirect(one, page, timeout, bareOnes)
    .then((value) => { answers[i] = { status: 'fulfilled', value }; }, (reason) => { answers[i] = { status: 'rejected', reason }; })));
  let timer = null;
  await Promise.race([settled, new Promise((done) => { timer = setTimeout(done, timeout + 500); })]);
  clearTimeout(timer);
  for (let i = 0; i < answers.length; i += 1) if (answers[i].status === 'pending') answers[i] = { status: 'rejected', reason: new ApiError('timeout', 0) };
  // Label products go first, so the label wins when both sources hold a barcode.
  // The label index is a few static files: it has usually answered by now.
  // A verified food comes before the same barcode from Open Food Facts, so `dedupe` keeps the verified one.
  let list = [...(await soon(fromLabels, 1500, [])), ...(await soon(fromChecked, 1200, [])), ...fromRestaurants, ...answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []))];
  const seenCodes = new Set();
  noLabelSeen.set(qs.words.join(' '), bareOnes
    .map((b) => ({ ...b, cover: coverage(b, qs.words) }))
    // One row per product: the same barcode, or the same name and brand under another barcode.
    .filter((b) => {
      const key = `${String(b.name || '').toLowerCase()}|${String(b.brand || '').toLowerCase()}`;
      if (b.cover < 0.6 || (b.code && seenCodes.has(b.code)) || seenCodes.has(key)) return false;
      if (b.code) seenCodes.add(b.code);
      seenCodes.add(key);
      return true;
    })
    .sort((a, b) => b.cover - a.cover).slice(0, 3));
  // A product Open Food Facts holds without label numbers may have its label
  // in the U.S. data: found by barcode, it becomes an ordinary result.
  if (LANG === 'en' && list) {
    const bareNow = noLabelSeen.get(qs.words.join(' ')) || [];
    const found = await soon(Promise.all(bareNow.map((b) => (b.code ? labels.lookup(b.code).catch(() => null) : null))), 1500, []);
    const hits = found.filter(Boolean);
    if (hits.length) {
      list = [...list, ...hits];
      noLabelSeen.set(qs.words.join(' '), bareNow.filter((b, i) => !found[i]));
    }
  }
  const failed = answers.some((a) => a.status === 'rejected');
  const offAnswered = answers.some((a) => a.status === 'fulfilled');
  // Open Food Facts unreachable or failing from here: try the app's own
  // server. Also when a label or a verified food did match: those come from
  // elsewhere, and must not hide that Open Food Facts never answered.
  if (failed && (!list.length || !offAnswered)) {
    try {
      const data = await request(`/search?q=${encodeURIComponent(qs.strict)}&page=${page}&lang=${LANG}`, { timeout });
      // A Worker older than 2.4.0 ignores lang: keep the names that read as this
      // language, and for other languages nothing (it cannot say which language
      // a name is in).
      if (data && Array.isArray(data.results) && (data.lang === LANG || LANG === 'en')) {
        list = [...list, ...data.results.map(tidy).filter((f) => f && nameFits(f.name, LANG))];
      }
    } catch (e2) { /* below */ }
    // Nothing answered: say so, rather than "no matches".
    if (!list.length) {
      const why = (answers.find((a) => a.status === 'rejected') || {}).reason || {};
      // A browser cannot tell a server error without CORS headers from no
      // connection, so only call it offline when the device says it is.
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      throw new ApiError(offline ? 'offline' : 'unavailable', why.status || 0);
    }
  }
  const ranked = rankPackaged(dedupe(list || []), query).slice(0, 40);
  const bareKept = noLabelSeen.get(qs.words.join(' ')) || [];
  if (ranked.length || bareKept.length) cacheWrite(key, ranked, bareKept);
  return ranked;
}

/** Barcode lookup. Resolves a Food, or null when the product is unknown. */
export async function lookupBarcode(code) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length < 6 || c.length > 14) return null;
  // The manufacturer's own label first (U.S. products): one small static file.
  try {
    const label = await labels.lookup(c);
    if (label) return label;
  } catch (e) {
    // fall through to Open Food Facts
  }
  // Then a food that passed the app's own review for this barcode.
  const checked = await lookupChecked(c);
  if (checked) return checked;
  try {
    const data = await request(`/barcode/${c}`);
    if (data && 'product' in data) return tidy(data.product);
  } catch (e) {
    // fall through
  }
  let res;
  try {
    res = await fetch(`${OFF_PRODUCT}/${c}.json?fields=${OFF_FIELDS},${langFields()}`, { signal: withTimeout(10000) });
  } catch (e) {
    throw new ApiError('offline', 0);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError('lookup failed', res.status);
  const data = await res.json();
  return data.status === 1 && data.product ? offToFood({ code: c, ...data.product }, { anyLanguage: true }) : null;
}

// ---- opt-in backup ----

export const backup = {
  /** { state, updated } or null when there is no backup for this device. */
  async get(deviceId) {
    const data = await request(`/sync?device=${encodeURIComponent(deviceId)}`);
    return data && data.state ? { state: data.state, updated: data.updated || null } : null;
  },
  async put(deviceId, state) {
    return request('/sync', { method: 'POST', body: { device: deviceId, state }, timeout: 20000 });
  },
  async remove(deviceId) {
    return request(`/sync?device=${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
  },
  /** A one-time code (valid ten minutes) that opens this backup on another device. */
  async link(deviceId) {
    return request('/sync/link', { method: 'POST', body: { device: deviceId } });
  },
  /** Redeem a code: { device, state, updated }. */
  async claim(code) {
    return request('/sync/claim', { method: 'POST', body: { code } });
  },
};

// ---- opt-in community and cloud AI (routes described in ARCHITECTURE.md) ----

export const social = {
  profile: (deviceId, profile) => request('/social/profile', { method: 'POST', body: { device: deviceId, ...profile } }),
  status: (deviceId, status) => request('/social/status', { method: 'POST', body: { device: deviceId, status } }),
  addBuddy: (deviceId, code) => request('/social/buddy', { method: 'POST', body: { device: deviceId, code } }),
  removeBuddy: (deviceId, code) => request('/social/buddy', { method: 'DELETE', body: { device: deviceId, code } }),
  feed: (deviceId) => request(`/social/feed?device=${encodeURIComponent(deviceId)}`),
  cheer: (deviceId, to, kind) => request('/social/cheer', { method: 'POST', body: { device: deviceId, to, kind } }),
  circle: (deviceId, action, payload = {}) => request('/social/circle', { method: 'POST', body: { device: deviceId, action, ...payload } }),
  leave: (deviceId) => request(`/social?device=${encodeURIComponent(deviceId)}`, { method: 'DELETE' }),
};

/** Cloud rephrase of a coach reply. Resolves { text } or throws; callers fall back to the on-device reply. */
export function coachCloud(deviceId, payload) {
  return request('/coach', { method: 'POST', body: { device: deviceId, ...payload }, timeout: 20000 });
}

/** Cloud split of "what I ate" into { items: [{ food, amount, unit }] } (rule J12). Callers check the items with cleanItems() and fall back to the on-device parser. */
export function describeCloud(deviceId, text, timeout = 12000) {
  return request('/parse', { method: 'POST', body: { device: deviceId, text }, timeout });
}

/** Quick add estimate (rule J18): { items: [{ food, amount, unit, kcal, protein, carbs, fat }] }. Callers check it with cleanEstimate() and fall back to the on-device estimate. Needs API 2.5.0. */
export function estimateCloud(deviceId, text, timeout = 20000) {
  return request('/estimate', { method: 'POST', body: { device: deviceId, text }, timeout });
}

/** Cloud reading of a meal photo (rule J13): { items: [{ food, amount, unit }] } or { fallback }. The photo is a small JPEG data URL and is not stored. */
export function photoCloud(deviceId, image, timeout = 25000) {
  return request('/photo', { method: 'POST', body: { device: deviceId, image }, timeout });
}

export async function health() {
  try {
    const data = await request('/health', { timeout: 5000 });
    return !!(data && data.ok);
  } catch (e) {
    return false;
  }
}
