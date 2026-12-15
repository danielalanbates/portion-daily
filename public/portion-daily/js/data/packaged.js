// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — how a typed search becomes an Open Food Facts query, and
// how the packaged results are ranked. Pure functions, unit-tested under Node.
//
// Why this exists (Dec 14 2026): Open Food Facts' search service treats the
// query as Lucene syntax and needs EVERY word in the product. So
// "Ben & Jerry's phish food non-dairy" found nothing: "-dairy" meant NOT dairy,
// the brand words are not in the product name, and the curly apostrophe an
// iPhone types split "Jerry’s" into "jerry" and "s". The fix:
//   1. clean the words (no symbols, no possessive s, no filler words);
//   2. ask for products with all the words; if that finds few, also ask for
//      products with ANY of them, which OFF ranks by how many match;
//   3. re-rank everything here by how many of the typed words the product
//      name and brand cover, so "Phish Food - Non-Dairy" by Ben & Jerry's
//      comes first.

// "bowl" and "bar" are not filler here: they name products (burrito bowl, Clif Bar).
const FILLER = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'on', 'in', 'my', 'some', 'plus', 'w', 'or', 'for', 'from', 'at', 'to', 'x', 'i', 'had', 'ate',
  'cup', 'cups', 'slice', 'slices', 'piece', 'pieces', 'serving', 'servings', 'pint', 'pints', 'can', 'cans', 'bottle', 'bottles',
  'oz', 'g', 'ml', 'grams', 'ounce', 'ounces', 'large', 'medium', 'small', 'grande', 'venti', 'tall']);

/** Words of a name or a query: lower case, accents folded, possessive s dropped, symbols split. */
export function words(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/'s\b/g, '').replace(/'/g, '')
    // Short brands joined by "&" stay one word ("A&W", "M&M's"), as Open Food
    // Facts indexes them; split apart they were dropped as one-letter filler.
    .replace(/(^|[^a-z0-9])([a-z0-9]{1,2})\s*&\s*([a-z0-9]{1,2})(?![a-z0-9])/g, '$1$2&$3')
    .split(/[^a-z0-9%&]+/).map((w) => w.replace(/^&+|&+$/g, '')).filter(Boolean)
    .flatMap((w) => JOINED[w] || [unpossessive(w)]);
}

// Words typed joined that labels write as two ("nondairy" is "Non-Dairy" on
// the pint, which Open Food Facts indexes as "non" and "dairy").
const JOINED = {
  nondairy: ['non', 'dairy'], dairyfree: ['dairy', 'free'], glutenfree: ['gluten', 'free'], sugarfree: ['sugar', 'free'],
  fatfree: ['fat', 'free'], lowfat: ['low', 'fat'], nonfat: ['non', 'fat'], plantbased: ['plant', 'based'],
};
// A brand's possessive typed without the apostrophe ("jerrys", "wendys",
// "mcdonalds") is not in the database, which indexes "Jerry's" as "jerry"
// (Dec 14 2026: "jerrys phish" found nothing, "jerry phish" works).
const POSSESSIVE = new Set(['mcdonalds', 'kelloggs', 'campbells', 'reeses', 'newmans', 'joes', 'annies', 'amys', 'bobs', 'nathans', 'hellmanns', 'smuckers', 'welchs', 'stouffers', 'dunkins', 'carls', 'culvers', 'chilis', 'applebees', 'popeyes', 'zaxbys', 'freddys']);
function unpossessive(w) {
  if (POSSESSIVE.has(w)) return w.slice(0, -1);
  return /^[a-z]{3,}ys$/.test(w) ? w.slice(0, -1) : w;
}

/** The words worth sending to the search: filler and amounts dropped (unless nothing else is left). */
export function queryWords(query) {
  const all = words(query);
  const kept = all.filter((w) => !FILLER.has(w) && !/^\d+(\.\d+)?$/.test(w));
  return (kept.length ? kept : all).slice(0, 8);
}

// Words too common to send in an "any of these words" search: on Dec 14 2026
// "ben OR jerry OR phish OR food OR non OR dairy" timed out at Open Food Facts
// because "food" and "non" match millions of products.
const GENERIC = new Set(['food', 'foods', 'non', 'free', 'original', 'classic', 'style', 'flavor', 'flavour', 'flavored',
  'flavoured', 'new', 'natural', 'plain', 'brand', 'dairy']);

/**
 * Query strings for Open Food Facts, or null when there is nothing to search.
 * strict: all the words. loose: any of the less common words (ranked here).
 * all: up to six short searches asked side by side. Open Food Facts needs
 * every word to match, and a brand typed as "Ben & Jerry's" often is not in
 * the product name, so the list also drops the first one or two words
 * ("phish food non dairy"), and asks for each uncommon word on its own
 * ("ben", "jerry", "phish"). One-word searches matter: on Dec 14 2026
 * "Ben and Jerry's non dairy phish food" found no Phish Food with label
 * numbers, because the few products named "Phish Food" were outranked by
 * hundreds named "Ben & Jerry's" in the any-word search; "phish" alone finds
 * all seven. The ranking here then puts the best match first.
 */
export function offQueries(query) {
  const q = queryWords(query);
  if (!q.length || q.join('').length < 2) return null;
  const strict = q.join(' ');
  const rare = q.filter((w) => !GENERIC.has(w) && w.length >= 3);
  const loose = rare.length > 1 ? rare.slice(0, 4).join(' OR ') : null;
  const all = [strict];
  const add = (ws) => { const s = ws.join(' '); if (ws.length && s.length >= 3 && !all.includes(s)) all.push(s); };
  if (q.length >= 4) add(q.slice(2));
  else if (q.length >= 3) add(q.slice(1));
  if (rare.length >= 2) for (const w of rare.slice(0, 3)) add([w]);
  if (loose) all.push(loose);
  return { strict, loose, all: all.slice(0, 6), words: q };
}

/** Does one typed word appear in a list of name words (as a word start, or as its singular)? */
export function covers(nameWords, w) {
  return nameWords.some((n) => n.startsWith(w) || w.startsWith(n) && n.length >= 4
    || (w.length > 3 && w.endsWith('s') && n.startsWith(w.slice(0, -1))));
}

/** Share (0 to 1) of the typed words that a food's name and brand cover. */
export function coverage(food, qWords) {
  if (!qWords.length) return 0;
  const n = words(`${food.name || ''} ${food.brand || ''}`);
  return qWords.filter((w) => covers(n, w)).length / qWords.length;
}

/**
 * How well a product's words follow the typed order: 2 for each typed word
 * that stands right after the one typed before it, 1 when it only comes
 * later. "chocolate milk" scores 2 on "Chocolate Milk", 0 on "Milk Chocolate".
 */
export function orderScore(textWords, qWords) {
  const at = qWords.map((w) => textWords.findIndex((n) => covers([n], w)));
  let score = 0;
  for (let i = 1; i < at.length; i += 1) {
    if (at[i] < 0 || at[i - 1] < 0) continue;
    if (at[i] - at[i - 1] === 1) score += 2; else if (at[i] > at[i - 1]) score += 1;
  }
  return score;
}

/**
 * Rank packaged results for a query: most typed words covered first; on a
 * tie, the manufacturer's own label (USDA Branded Foods, source 'fdc') before
 * a crowd-sourced entry (Dec 15 2026: for "quest protein bar" seven volunteer
 * entries named exactly that, with calories from 180 to 338 per 100 g, stood
 * above every label product, whose names are the flavor and whose brand is
 * "Quest"); then the product whose own name holds the distinctive words (the
 * ones most results lack, like "phish" rather than the brand "ben jerry");
 * then the one whose brand and name hold the words in the order typed; then
 * the shorter (less padded) name, then the order the source gave.
 */
export function rankPackaged(foods, query) {
  const q = queryWords(query);
  const texts = foods.map((f) => words(`${f.name || ''} ${f.brand || ''}`));
  const common = new Set(q.filter((w) => texts.filter((t) => covers(t, w)).length > foods.length / 2));
  return foods
    .map((f, i) => {
      const nameWords = words(f.name);
      const own = q.filter((w) => !common.has(w) && covers(nameWords, w)).length;
      return { f, i, c: coverage(f, q), own, ord: orderScore(words(`${f.brand || ''} ${f.name || ''}`), q), src: f.source === 'fdc' || f.source === 'checked' ? 0 : 1, len: nameWords.length };
    })
    .sort((a, b) => (b.c - a.c) || (a.src - b.src) || (b.own - a.own) || (b.ord - a.ord) || (a.len - b.len) || (a.i - b.i))
    .map((x) => x.f);
}

/**
 * Keep the first of each product: same barcode (leading zeros aside: one
 * source writes a UPC with 12 digits, another with 13), or the same name,
 * brand and calories (Open Food Facts often has one product under several
 * barcodes).
 */
export function dedupe(foods) {
  const seen = new Set();
  const out = [];
  for (const f of foods) {
    const kcal = f.per100 && Number.isFinite(f.per100.kcal) ? Math.round(f.per100.kcal) : '';
    const same = `${words(f.name).join(' ')}|${words(f.brand).join(' ')}|${kcal}`;
    const code = f.code ? String(f.code).replace(/^0+/, '') : '';
    if ((code && seen.has(code)) || seen.has(same)) continue;
    if (code) seen.add(code);
    seen.add(same);
    out.push(f);
  }
  return out;
}
