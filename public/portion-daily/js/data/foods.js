// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — food search on the device. Two sources live here:
//   • the generic table (foods-generic.json: USDA FoodData Central SR Legacy,
//     public domain), loaded on first search and kept by the service worker,
//     so common foods are found offline;
//   • the user's own foods (custom foods, favorites, recipes, recents).
// Packaged foods come from the network (core/api.js). The pure functions
// (tokenize, scoreName, toFood, searchRows) are unit-tested under Node.

const TABLE_URL = './js/data/foods-generic.json';

let table = null;      // { fields, foods: [...rows], names: [lower-cased names] }
let loading = null;

/** Lower-case words of a query or a name, accents folded. */
export function tokenize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    // "Jerry’s" (an iPhone's curly apostrophe) and "Jerry's" are both "jerry".
    .replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/'s\b/g, '').replace(/'/g, '')
    .split(/[^a-z0-9%]+/).filter(Boolean);
}

// Words a person types that name no food ("bagel with cream cheese"), and
// spellings the USDA names spell another way. Used for queries only.
const STOP_WORDS = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'on', 'in', 'my', 'some', 'plus', 'w', 'or', 'for', 'from', 'at', 'to', 'cup', 'cups', 'slice', 'slices', 'piece', 'pieces', 'bowl', 'serving', 'homemade']);
const SPELLINGS = { omelette: 'omelet', omelettes: 'omelet', yoghurt: 'yogurt', yoghurts: 'yogurt', donut: 'doughnut', donuts: 'doughnut', porridge: 'oatmeal', oats: 'oat', expresso: 'espresso', hashbrown: 'hash', hashbrowns: 'hash', grey: 'gray', flavour: 'flavor', colour: 'color' };

/** The words of a search query: stop words dropped (unless nothing else is left), spellings folded. */
export function queryTokens(query) {
  const all = tokenize(query).map((w) => SPELLINGS[w] || w);
  const kept = all.filter((w) => !STOP_WORDS.has(w));
  return kept.length ? kept : all;
}

/**
 * A looser match for when the strict one finds little: the name matches some
 * of the query words, and each missing word costs a lot. Returns
 * { score, key } (key = which words matched) or null. One-word queries stay strict.
 */
export function looseMatch(nameWords, queryWords) {
  if (queryWords.length < 2) return null;
  let score = 0;
  const key = [];
  for (const q of queryWords) {
    const s = scoreName(nameWords, [q]);
    if (s > 0) { key.push(q); score += s + Math.min(12, nameWords.length) * 0.6; }
  }
  if (!key.length) return null;
  return { score: score - (queryWords.length - key.length) * 15 - Math.min(12, nameWords.length) * 0.6, key: key.join(' ') };
}

/** Loose score only (0 = no match). */
export function scoreLoose(nameWords, queryWords) {
  const m = looseMatch(nameWords, queryWords);
  return m ? m.score : 0;
}

/**
 * Order loose hits so each part of a mixed dish shows up near the top:
 * "bagel with cream cheese" gives the best cream cheese AND the best bagel
 * before a second cream cheese. hits: [score, payload, key].
 */
function spreadLoose(hits) {
  hits.sort((a, b) => b[0] - a[0]);
  const seen = new Set();
  const first = [];
  const rest = [];
  for (const hit of hits) {
    if (seen.has(hit[2])) rest.push(hit);
    else { seen.add(hit[2]); first.push(hit); }
  }
  return [...first, ...rest];
}

/**
 * How well a food name matches the query words (higher is better; 0 = no match).
 * Every query word must start some word of the name ("chick br" matches
 * "Chicken, broilers or fryers, breast…"). Earlier matches, whole-word
 * matches and shorter names rank higher.
 */
export function scoreName(nameWords, queryWords) {
  if (!queryWords.length) return 0;
  let score = 0;
  for (const q of queryWords) {
    let best = 0;
    for (let i = 0; i < nameWords.length; i++) {
      const w = nameWords[i];
      // A one-letter word ("m" of "M&M's") must be a whole word: "m" is not "mango".
      if (q.length === 1 && w !== q) continue;
      if (!w.startsWith(q)) {
        // plural/singular: "eggs" finds "egg", "berry" finds "berries"
        const stem = q.length > 3 && q.endsWith('s') ? q.slice(0, -1) : null;
        if (!(stem && w.startsWith(stem))) continue;
      }
      const exact = w === q || w === `${q}s` || `${w}s` === q ? 4 : 0;
      const position = Math.max(0, 6 - i * 2);
      best = Math.max(best, 10 + exact + position);
    }
    if (!best) return 0;
    score += best;
  }
  return score - Math.min(12, nameWords.length) * 0.6;
}

/** A row of the generic table -> Food. Row layout is given by `fields`. */
export function toFood(row, fields) {
  const get = (k) => row[fields.indexOf(k)];
  const per100 = { kcal: get('kcal') ?? 0, protein: get('protein') ?? 0, fat: get('fat') ?? 0, carbs: get('carbs') ?? 0 };
  for (const k of ['fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol']) {
    const v = get(k);
    if (v !== null && v !== undefined) per100[k] = v;
  }
  const portions = (get('portions') || []).map(([label, grams]) => ({ label, grams }));
  return {
    id: `usda:${get('id')}`, name: get('name'), brand: '', source: 'usda', per100, portions,
    liquid: false, ingredients: '', categories: get('group') || '', common: !!get('common'),
  };
}

/**
 * Search any list of [name, payload, boost, ownName] rows. Returns payloads,
 * best first. When a row gives ownName (the food's name without its brand), a
 * loose match must match that name too, so "Ben & Jerry's cherry garcia" does
 * not bring up the user's Ben & Jerry's Phish Food on the brand words alone.
 */
export function searchRows(rows, query, limit = 25) {
  const q = queryTokens(query);
  if (!q.length) return [];
  const hits = [];
  const loose = [];
  for (const [name, payload, boost = 0, ownName = null] of rows) {
    const words = tokenize(name);
    const s = scoreName(words, q);
    if (s > 0) hits.push([s + boost, payload]);
    else if (q.length > 1) {
      const m = looseMatch(words, q);
      if (m && (ownName === null || looseMatch(tokenize(ownName), q))) loose.push([m.score + boost, payload, m.key]);
    }
  }
  hits.sort((a, b) => b[0] - a[0]);
  // Strict matches first; looser ones fill in when there are few.
  const out = hits.length >= 3 ? hits : [...hits, ...spreadLoose(loose)];
  return out.slice(0, limit).map((x) => x[1]);
}

/** Load the generic table once. Resolves false when it is not available (offline before first load). */
export async function loadGeneric() {
  if (table) return true;
  if (!loading) {
    loading = fetch(TABLE_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.foods) && Array.isArray(data.fields)) {
          const nameAt = data.fields.indexOf('name');
          table = { fields: data.fields, foods: data.foods, words: data.foods.map((row) => tokenize(row[nameAt])), common: data.fields.indexOf('common') };
        }
        return !!table;
      })
      .catch(() => false)
      .finally(() => { loading = null; });
  }
  return loading;
}

/** Edit distance between two words (letters added, dropped, changed or swapped), or max + 1 once it passes max. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      low = Math.min(low, d);
    }
    if (low > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Typo fixes for the query words: a word of four letters or more that starts
 * no word in `vocab` (Map word -> how often it appears) becomes the closest
 * known word, one edit away (two for words of seven letters or more); on a
 * tie the more common word wins. "bananna" -> "banana", "brocoli" -> "broccoli".
 * Returns the fixed words, or null when nothing changed.
 */
export function fixSpelling(queryWords, vocab) {
  let changed = false;
  const out = queryWords.map((w) => {
    if (w.length < 4 || /\d/.test(w) || vocab.has(w)) return w;
    for (const v of vocab.keys()) if (v.startsWith(w)) return w;
    const max = w.length >= 7 ? 2 : 1;
    let best = null;
    let bestD = max + 1;
    let bestN = -1;
    for (const [v, n] of vocab) {
      if (v.length < 3) continue;
      const d = editDistance(w, v, max);
      if (d < bestD || (d === bestD && n > bestN)) { best = v; bestD = d; bestN = n; }
    }
    if (best && bestD <= max) { changed = true; return best; }
    return w;
  });
  return changed ? out : null;
}

// Words people type that the common-foods table lacks (drinks, big brands).
// They count as known, so "latte" is never "fixed" to "late", and a typo of
// one of them ("starbuks") is fixed to it, not to "starburst".
const EXTRA_WORDS = ['latte', 'lattes', 'macchiato', 'cappuccino', 'frappuccino', 'americano', 'cortado', 'mocha', 'chai', 'matcha',
  'boba', 'kombucha', 'smoothie', 'acai', 'poke', 'burrito', 'quesadilla', 'starbucks', 'dunkin', 'chipotle', 'mcdonalds', 'subway',
  'chickfila', 'panera', 'costco', 'kirkland', 'trader', 'chobani', 'fairlife', 'clif', 'kind', 'quest', 'premier', 'oreo', 'oreos',
  'cheerios', 'doritos', 'cheetos', 'pringles', 'gatorade', 'celsius', 'monster', 'redbull', 'liquid', 'protein', 'shake', 'bowl'];

let vocabCache = null;
function tableVocab() {
  if (!vocabCache && table) {
    vocabCache = new Map(EXTRA_WORDS.map((w) => [w, 50]));
    for (const ws of table.words) for (const w of ws) vocabCache.set(w, (vocabCache.get(w) || 0) + 1);
  }
  return vocabCache;
}

/**
 * The query with typos fixed against the common-foods table, or null when
 * every typed word is known there or nothing close was found.
 * Only used when the words as typed match no food in full.
 */
export function correctedQuery(query) {
  if (!table) return null;
  const q = queryTokens(query);
  if (!q.length || genericCore(q, 1, true).length) return null;
  const fixed = fixSpelling(q, tableVocab());
  return fixed ? fixed.join(' ') : null;
}

/**
 * Generic foods matching the query (empty until the table has loaded). When
 * the words as typed match no food in full, a typo is fixed first
 * ("bananna" -> banana); add.js shows the fixed words.
 */
export function searchGeneric(query, limit = 25) {
  if (!table) return [];
  const q = queryTokens(query);
  if (!q.length) return [];
  const fixed = correctedQuery(query);
  return genericCore(fixed ? queryTokens(fixed) : q, limit);
}

function genericCore(q, limit, strictOnly = false) {
  const hits = [];
  const loose = [];
  for (let i = 0; i < table.foods.length; i++) {
    let s = scoreName(table.words[i], q);
    const strict = s > 0;
    const m = strict || q.length < 2 ? null : looseMatch(table.words[i], q);
    if (!strict && !m) continue;
    if (m) s = m.score;
    // Everyday foods first; among them, the more basic form (a higher rank in
    // the curation list) wins a tie: "eggs" -> whole egg before egg white.
    const rank = table.common >= 0 ? table.foods[i][table.common] : 0;
    if (rank) s += 8 + Math.min(rank, 1000) / 1000;
    if (strict) hits.push([s, i]); else loose.push([s, i, m.key]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  // Strict matches first; looser ones fill in when there are few ("avocado toast").
  const out = hits.length >= 3 || strictOnly ? hits : [...hits, ...spreadLoose(loose)];
  return out.slice(0, limit).map(([, i]) => toFood(table.foods[i], table.fields));
}

/** Generic foods by their exact plain names (for the planner's everyday fallbacks). Empty until the table has loaded. */
export function genericByNames(names) {
  if (!table) return [];
  const nameAt = table.fields.indexOf('name');
  const want = new Set(names);
  const out = [];
  for (const row of table.foods) if (want.has(row[nameAt])) out.push(toFood(row, table.fields));
  return out.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
}

export function genericLoaded() {
  return !!table;
}

/** The user's own foods matching the query: custom foods and recipes first, then recently logged. */
export function searchMine(state, recents, query, limit = 20) {
  const favorites = new Set(state.foods.favorites);
  const rows = [];
  for (const f of state.foods.custom) rows.push([`${f.name} ${f.brand}`, f, favorites.has(f.id) ? 6 : 3, f.name]);
  for (const f of state.foods.recipes) rows.push([f.name, f, 4]);
  const have = new Set(rows.map((r) => r[1].id));
  for (const r of recents) {
    if (r.foodId && have.has(r.foodId)) continue;
    rows.push([`${r.name} ${r.brand}`, recentToFood(r), 2, r.name]);
  }
  return searchRows(rows, query, limit);
}

/** A recently logged entry as a Food, remembering the amount last used. */
export function recentToFood(r) {
  return {
    id: r.foodId || null, name: r.name, brand: r.brand || '', source: r.source || 'recent', per100: r.per100,
    portions: r.portionLabel && r.qty ? [{ label: r.portionLabel, grams: Math.round((r.grams / r.qty) * 10) / 10 }] : [],
    liquid: false, ingredients: '', categories: '', lastGrams: r.grams, lastQty: r.qty || null, lastPortion: r.portionLabel || null, lastMeal: r.meal,
  };
}

/** Merge result lists, dropping repeats of the same food (by id, else by name + brand + kcal). */
export function mergeResults(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const f of list || []) {
      const key = f.id || `${f.name.toLowerCase()}|${(f.brand || '').toLowerCase()}|${f.per100.kcal}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(f);
    }
  }
  return out;
}
