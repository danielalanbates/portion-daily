// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — brand-name foods from USDA FoodData Central "Branded Foods":
// the nutrition label as the manufacturer filed it, for about 430,000 products
// sold in the United States. Public domain. Pure functions plus one small
// index reader; unit-tested under Node.
//
// The data is far too large for the device, and a database search would cost
// server time on every keystroke, so it is published as small static files
// that Cloudflare serves from its edge for free (built by
// tools/portion-daily/build_branded.mjs, deployed with the Worker):
//
//   meta.json        { version, source, built, count, shard, bounds, cats }
//   i/<n>.json       products n*shard … in barcode order: a list of records
//   p/<abc>.json     every indexed word that starts "abc": { word: postings }
//                    or { word: N } when the word has its own file
//   t/<word>.json    postings of a word found in N (many) products
//
// Barcode order keeps one maker's products together (a barcode starts with
// the maker's prefix), so a brand search touches few files. A posting is one
// number holding three things: the gap to the product before, where the word
// stands in "brand name" (0 to 7), and how many words the product's brand and
// name hold. That is enough to choose the closest products before a single
// record has been downloaded: words in the order typed first ("chocolate
// milk" before "milk chocolate"), then the fewest words (for "cheerios" the
// box called just "Cheerios" beats "Honey Nut Cheerios Treat Bars").
// Products that differ only in package size share one index entry; each is
// still found by its own barcode.
//
// The same code builds the index and reads it, so the two cannot drift.

import { words, queryWords } from './packaged.js';

export const BRANDS = {
  VERSION: 'v1',
  SHARD: 64,           // products per i/ file
  OWN_FILE: 300,       // a word in this many products or more gets its own t/ file
  MAX_SHARDS: 8,       // product files one search may download
  LIMIT: 24,           // products one search returns
  PREFIX_WORDS: 4,     // a half-typed last word stands for this many longer words at most
  MAX_COUNT: 31,
  MAX_POS: 7,
};

/** Record layout in i/<n>.json. */
export const FIELDS = ['code', 'fdcId', 'name', 'brand', 'kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg', 'serving', 'servingLabel', 'liquid', 'cat', 'ingredients'];
const AT = Object.fromEntries(FIELDS.map((k, i) => [k, i]));

/** A barcode as 14 digits (GTIN-14: UPC-A and EAN-13 padded with zeros), or null. */
export function gtin14(code) {
  const d = String(code ?? '').replace(/\D/g, '');
  if (d.length < 6 || d.length > 14 || /^0+$/.test(d)) return null;
  return d.padStart(14, '0');
}

/** The form a typed word is looked up under: plural s dropped ("cheerios" -> "cheerio"). */
export function stem(word) {
  const w = String(word || '');
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
}

/** The forms a label word is filed under: stem(), plus "berries" -> "berry" and "tomatoes" -> "tomato". */
export function indexStems(word) {
  const out = [stem(word)];
  if (word.length > 4 && word.endsWith('ies')) out.push(`${word.slice(0, -3)}y`);
  if (word.length > 4 && word.endsWith('oes')) out.push(word.slice(0, -2));
  return out;
}

// Words on nearly every label, or that say nothing about the food.
const SKIP = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'in', 'on', 'for', 'to', 'by', 'or', '&', 'inc', 'llc', 'co', 'oz', 'g', 'ml', 'lb', 'ct', 'pk']);

/**
 * The words a product is filed under, from its brand and name, each with the
 * place it first stands at (brand first, as people type it): Map(word -> position).
 * A plural is filed under each of its singular spellings, at the same place.
 */
export function brandTokens(name, brand) {
  const out = new Map();
  let at = 0;
  for (const w of words(`${brand || ''} ${name || ''}`)) {
    if (SKIP.has(w) || (w.length < 2 && !/\d/.test(w)) || w.length > 24) continue;
    const stems = indexStems(w);
    if (out.has(stems[0])) continue;
    for (const s of stems) if (!out.has(s)) out.set(s, Math.min(BRANDS.MAX_POS, at));
    at += 1;
  }
  return out;
}

/** How many distinct words a product's brand and name hold (the closeness count). */
export function wordCount(name, brand) {
  const out = new Set();
  for (const w of words(`${brand || ''} ${name || ''}`)) if (!SKIP.has(w) && !(w.length < 2 && !/\d/.test(w)) && w.length <= 24) out.add(stem(w));
  return Math.max(1, Math.min(BRANDS.MAX_COUNT, out.size));
}

/** The words of a typed search, as the index files them. */
export function searchTokens(query) {
  return [...new Set(queryWords(query).map(stem).filter((w) => !SKIP.has(w)))].slice(0, 6);
}

/** A word as a file name: letters and digits stay, anything else becomes _hex. */
export function fileKey(s) {
  return String(s).replace(/[^a-z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}`);
}

/** Which p/ file a word is in: its first three characters. */
export function prefixOf(token) { return fileKey(String(token).slice(0, 3)); }

/** [[id, count, position], …] in id order -> the numbers stored in a file. */
export function encodePostings(list) {
  const out = [];
  let prev = 0;
  for (const [id, count, pos = BRANDS.MAX_POS] of list) {
    out.push(((id - prev) * 8 + Math.max(0, Math.min(BRANDS.MAX_POS, pos))) * 32 + Math.max(1, Math.min(BRANDS.MAX_COUNT, count)));
    prev = id;
  }
  return out;
}

/** The numbers stored in a file -> Map(id -> position * 32 + count). */
export function decodePostings(nums) {
  const out = new Map();
  let id = 0;
  for (const n of nums || []) {
    const rest = Math.floor(n / 32);
    id += Math.floor(rest / 8);
    out.set(id, (rest % 8) * 32 + (n % 32));
  }
  return out;
}

/**
 * How well a product's word places follow the typed order: 2 for each typed
 * word that stands right after the one typed before it, 1 when it only comes
 * later. A place at the cap (7 or beyond) is not counted.
 */
export function phraseScore(places) {
  let score = 0;
  for (let i = 1; i < places.length; i += 1) {
    const a = places[i - 1];
    const b = places[i];
    if (a >= BRANDS.MAX_POS || b >= BRANDS.MAX_POS) continue;
    if (b - a === 1) score += 2; else if (b > a) score += 1;
  }
  return score;
}

/**
 * Is a label believable? Energy at most 950 kcal and macronutrients at most
 * 105 g per 100 g, and energy roughly what the macronutrients give (Atwater
 * 4/9/4, with room for fiber, sugar alcohols and label rounding). The same
 * test the Worker applies to Open Food Facts products.
 */
export function plausibleLabel(p) {
  if (!p || !Number.isFinite(p.kcal) || p.kcal < 0 || p.kcal > 950) return false;
  const m = [p.protein, p.fat, p.carbs];
  if (m.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) return false;
  if (m[0] + m[1] + m[2] > 105) return false;
  const atwater = 4 * p.protein + 9 * p.fat + 4 * p.carbs;
  if (atwater > 40 && (p.kcal < atwater * 0.5 || p.kcal > atwater * 1.6 + 20)) return false;
  return true;
}

/** One stored record -> Food (the shape the rest of the app uses). */
export function recordToFood(rec, cats = []) {
  if (!Array.isArray(rec) || !rec[AT.name]) return null;
  const per100 = { kcal: rec[AT.kcal] ?? 0, protein: rec[AT.protein] ?? 0, fat: rec[AT.fat] ?? 0, carbs: rec[AT.carbs] ?? 0 };
  for (const k of ['fiber', 'sugar', 'satFat', 'sodiumMg']) if (rec[AT[k]] !== null && rec[AT[k]] !== undefined) per100[k] = rec[AT[k]];
  const grams = rec[AT.serving];
  const code = String(rec[AT.code] || '');
  return {
    id: `fdc:${rec[AT.fdcId]}`, code: code || null, name: rec[AT.name], brand: rec[AT.brand] || '', source: 'fdc', per100,
    portions: grams > 0 && grams <= 2000 ? [{ label: rec[AT.servingLabel] || '1 serving', grams }] : [],
    liquid: !!rec[AT.liquid], ingredients: rec[AT.ingredients] || '', categories: cats[rec[AT.cat]] || '', image: null,
  };
}

/**
 * Reader for the published index. fetchJson(path) resolves the parsed file,
 * null when the file does not exist, and throws when the network fails.
 *   lookup(code)            -> Food or null
 *   search(query, { limit }) -> Food[] (closest names first; the caller ranks)
 * Files are kept in memory for the session; a missing index answers [] and null.
 */
export function createBrandIndex({ fetchJson }) {
  const files = new Map();   // path -> Promise(json or null)
  const get = (path) => {
    if (!files.has(path)) {
      const p = Promise.resolve().then(() => fetchJson(path));
      // A failed download is not remembered, so the next search tries again.
      p.catch(() => files.delete(path));
      files.set(path, p);
    }
    return files.get(path);
  };
  const meta = async () => {
    const m = await get('meta.json');
    return m && Array.isArray(m.bounds) && m.shard > 0 ? m : null;
  };

  /** Map(id -> position * 32 + count) of the products holding a word, or null when no product does. */
  async function postings(word, lastTyped) {
    const file = (await get(`p/${prefixOf(word)}.json`)) || {};
    const has = Object.prototype.hasOwnProperty.call(file, word);
    const size = (w) => (Array.isArray(file[w]) ? file[w].length : file[w]);
    const own = async (w) => (Array.isArray(file[w]) ? decodePostings(file[w]) : decodePostings(await get(`t/${fileKey(w)}.json`)));
    // The last word may be half typed ("cheer"): unless it is already a much
    // used word, the most used longer words that start with it count too.
    let longer = [];
    if (lastTyped && word.length >= 3 && (!has || size(word) < BRANDS.OWN_FILE)) {
      longer = Object.keys(file).filter((w) => w !== word && w.startsWith(word)).sort((a, b) => size(b) - size(a)).slice(0, BRANDS.PREFIX_WORDS);
    }
    if (!has && !longer.length) return null;
    const out = has ? await own(word) : new Map();
    for (const m of await Promise.all(longer.map(own))) for (const [id, v] of m) if (!out.has(id)) out.set(id, v);
    return out;
  }

  /** Products in every list: [id, count, phrase score], lists given in typed order. */
  function intersect(lists) {
    const smallest = lists.reduce((a, b) => (b.size < a.size ? b : a));
    const out = [];
    for (const [id, v] of smallest) {
      if (!lists.every((m) => m.has(id))) continue;
      out.push([id, v % 32, phraseScore(lists.map((m) => Math.floor(m.get(id) / 32)))]);
    }
    return out;
  }

  async function search(query, { limit = BRANDS.LIMIT } = {}) {
    const q = searchTokens(query);
    if (!q.length || q.join('').length < 3) return [];
    const m = await meta();
    if (!m) return [];
    const lists = (await Promise.all(q.map((w, i) => postings(w, i === q.length - 1)))).filter(Boolean);
    if (!lists.length) return [];
    let hits = intersect(lists);
    // No product holds every word: accept the ones that miss a single word.
    if (!hits.length && lists.length >= 3) {
      const seen = new Map();
      for (let skip = 0; skip < lists.length; skip += 1) for (const hit of intersect(lists.filter((_, i) => i !== skip))) if (!seen.has(hit[0])) seen.set(hit[0], hit);
      hits = [...seen.values()];
    }
    // Words in the order typed first, then the fewest words beyond the typed ones, then barcode order.
    hits.sort((a, b) => (b[2] - a[2]) || (a[1] - b[1]) || (a[0] - b[0]));
    const want = new Map();   // shard -> [index in shard]
    let taken = 0;
    for (const [id] of hits) {
      if (taken >= limit) break;
      const shard = Math.floor(id / m.shard);
      if (!want.has(shard)) { if (want.size >= BRANDS.MAX_SHARDS) continue; want.set(shard, []); }
      want.get(shard).push(id % m.shard);
      taken += 1;
    }
    const order = new Map(hits.map(([id], i) => [id, i]));
    const found = [];
    await Promise.all([...want].map(async ([shard, picks]) => {
      const rows = (await get(`i/${shard}.json`)) || [];
      for (const at of picks) { const f = recordToFood(rows[at], m.cats); if (f) found.push([order.get(shard * m.shard + at), f]); }
    }));
    return found.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  async function lookup(code) {
    const g = gtin14(code);
    if (!g) return null;
    const m = await meta();
    if (!m) return null;
    // The last file whose first barcode is not after this one.
    let lo = 0;
    let hi = m.bounds.length - 1;
    if (g < m.bounds[0]) return null;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (m.bounds[mid] <= g) lo = mid; else hi = mid - 1;
    }
    const rows = (await get(`i/${lo}.json`)) || [];
    const rec = rows.find((r) => gtin14(r[AT.code]) === g);
    return rec ? recordToFood(rec, m.cats) : null;
  }

  return { meta, search, lookup };
}
