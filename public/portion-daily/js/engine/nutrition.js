// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — nutrient arithmetic for entries, days, meals and recipes.
// Pure. Every food carries values per 100 g (per 100 ml when liquid); an
// entry is a snapshot of those values plus the grams eaten.

/** Every nutrient the app can track. `core` ones are always present on a food. */
export const NUTRIENTS = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', places: 0, core: true },
  { key: 'protein', label: 'Protein', unit: 'g', places: 1, core: true },
  { key: 'fat', label: 'Fat', unit: 'g', places: 1, core: true },
  { key: 'carbs', label: 'Carbs', unit: 'g', places: 1, core: true },
  { key: 'fiber', label: 'Fiber', unit: 'g', places: 1, core: false },
  { key: 'sugar', label: 'Sugar', unit: 'g', places: 1, core: false },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', places: 1, core: false },
  { key: 'sodiumMg', label: 'Sodium', unit: 'mg', places: 0, core: false },
  { key: 'alcohol', label: 'Alcohol', unit: 'g', places: 1, core: false },
];
const KEYS = NUTRIENTS.map((n) => n.key);
const OPTIONAL = NUTRIENTS.filter((n) => !n.core).map((n) => n.key);

// Atwater general factors, kcal per gram.
export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9, alcohol: 7 };

const fin = (v) => (Number.isFinite(v) ? v : 0);
const r1 = (v) => Math.round(v * 10) / 10;

// ---- counted foods (rule J21) ----

// A portion that is a measure, not a thing you count.
const MEASURE_WORD = /\b(oz|ounces?|cups?|tbsp|tablespoons?|tsp|teaspoons?|fl|ml|l|g|grams?|kg|lb|inch|inches|serving|servings)\b/i;
// Sizes that are not the ordinary one.
const ODD_SIZE = /\b(mini|miniature|bite|extra|jumbo|large|small|thin|thick|footlong|cocktail|king|snack|fun)\b/i;

/** Is this portion label a counted thing ("1 large egg", "1 nugget", "1 piece")? */
export function countedPortion(label) {
  const text = String(label || '');
  return /^\s*1\s+\S/.test(text) && !MEASURE_WORD.test(text.replace(/\([^)]*\)/g, ' '));
}

/**
 * Which of a food's portions the amount box should start on. Foods that come
 * in units are logged by the count: when the first portion is the survey's
 * abstract "1 serving" and the food also has a counted portion ("1 nugget",
 * "1 piece", "1 medium"), the counted one leads, the ordinary size first
 * ("1 medium" or "1 regular" before "1 miniature" or "1 large"). Any other
 * first portion is left alone: "1 cup" of rice and "1 large egg" are already
 * what a person means. Returns an index into `portions` (0 when empty).
 * @science J21
 */
export function defaultPortionIndex(portions) {
  const list = Array.isArray(portions) ? portions : [];
  if (!list.length || !/^\s*1\s+serving\b/i.test(String(list[0].label || ''))) return 0;
  const counted = list.map((p, i) => ({ i, label: String(p.label || '') })).filter((p) => p.i > 0 && countedPortion(p.label));
  if (!counted.length) return 0;
  const usual = counted.find((p) => /\b(medium|regular)\b/i.test(p.label)) || counted.find((p) => !ODD_SIZE.test(p.label)) || counted[0];
  return usual.i;
}

export function zeroTotals() {
  const t = {};
  for (const k of KEYS) t[k] = 0;
  return t;
}

/** Nutrients of `grams` of a food (or of an entry: pass the entry itself). */
export function amountOf(per100, grams) {
  const f = fin(grams) / 100;
  const out = {};
  for (const k of KEYS) {
    if (per100 && Number.isFinite(per100[k])) out[k] = per100[k] * f;
  }
  for (const k of ['kcal', 'protein', 'fat', 'carbs']) if (!(k in out)) out[k] = 0;
  return out;
}

export function entryTotals(entry) {
  return amountOf(entry.per100, entry.grams);
}

/**
 * Add up entries. Returns { totals, coverage, count } where totals are
 * rounded (kcal and sodium to whole numbers, the rest to 0.1) and
 * coverage[k] is the share of calories that came from entries which HAVE a
 * value for optional nutrient k — so the UI can say "fiber is unknown for a
 * third of today's food" instead of showing a falsely low number.
 */
export function sumEntries(entries) {
  const totals = zeroTotals();
  const knownKcal = {};
  for (const k of OPTIONAL) knownKcal[k] = 0;
  let kcalAll = 0;
  let count = 0;
  for (const e of entries || []) {
    if (!e || !e.per100) continue;
    const a = entryTotals(e);
    count += 1;
    kcalAll += fin(a.kcal);
    for (const k of KEYS) totals[k] += fin(a[k]);
    for (const k of OPTIONAL) if (Number.isFinite(e.per100[k])) knownKcal[k] += fin(a.kcal);
  }
  const coverage = {};
  for (const k of OPTIONAL) coverage[k] = kcalAll > 0 ? Math.round((knownKcal[k] / kcalAll) * 100) / 100 : (count ? 1 : 0);
  for (const k of KEYS) totals[k] = k === 'kcal' || k === 'sodiumMg' ? Math.round(totals[k]) : r1(totals[k]);
  return { totals, coverage, count };
}

export function sumDay(day) {
  return sumEntries(day && Array.isArray(day.entries) ? day.entries : []);
}

/** [{ meal, entries, totals }] in the user's meal order; entries filed under a meal that no longer exists go last. */
export function byMeal(day, mealNames) {
  const entries = day && Array.isArray(day.entries) ? day.entries : [];
  const names = [...mealNames];
  for (const e of entries) if (!names.includes(e.meal)) names.push(e.meal);
  return names.map((meal) => {
    const list = entries.filter((e) => e.meal === meal);
    return { meal, entries: list, totals: sumEntries(list).totals };
  });
}

/** Calories implied by the macros (Atwater 4/9/4, alcohol 7). */
export function kcalFromMacros({ protein = 0, fat = 0, carbs = 0, alcohol = 0 }) {
  return fin(protein) * KCAL_PER_G.protein + fin(fat) * KCAL_PER_G.fat + fin(carbs) * KCAL_PER_G.carbs + fin(alcohol) * KCAL_PER_G.alcohol;
}

/** Share of energy from each macro, as whole percentages that sum to 100 (or all zero). */
export function macroSplit(totals) {
  const p = fin(totals.protein) * 4;
  const f = fin(totals.fat) * 9;
  const c = fin(totals.carbs) * 4;
  const a = fin(totals.alcohol) * 7;
  const sum = p + f + c + a;
  if (sum <= 0) return { protein: 0, fat: 0, carbs: 0, alcohol: 0 };
  const raw = { protein: (p / sum) * 100, fat: (f / sum) * 100, carbs: (c / sum) * 100, alcohol: (a / sum) * 100 };
  // Largest-remainder rounding so the four parts add up to exactly 100.
  const out = {};
  let used = 0;
  for (const k of Object.keys(raw)) { out[k] = Math.floor(raw[k]); used += out[k]; }
  const order = Object.keys(raw).sort((x, y) => (raw[y] - Math.floor(raw[y])) - (raw[x] - Math.floor(raw[x])));
  for (let i = 0; used < 100; i++, used++) out[order[i % order.length]] += 1;
  return out;
}

/** kcal per gram: under 1.5 is filling for few calories, over 4 is energy-dense. */
export function energyDensity(per100) {
  return per100 && Number.isFinite(per100.kcal) ? per100.kcal / 100 : null;
}

/** Grams of protein per 100 kcal: a quick "is this a good protein source" figure. */
export function proteinPer100Kcal(per100) {
  if (!per100 || !(per100.kcal > 0)) return 0;
  return r1((fin(per100.protein) / per100.kcal) * 100);
}

/** The grams behind a portion choice: qty × portion.grams. */
export function gramsFor(qty, portionGrams) {
  const g = fin(Number(qty)) * fin(Number(portionGrams));
  return g > 0 ? Math.round(g * 10) / 10 : 0;
}

/** Cooked weight from raw weight and a yield factor (0.74 for chicken breast: 270 g raw → 200 g cooked). */
export function cookedGrams(rawGrams, yieldFactor) {
  if (!(rawGrams > 0) || !(yieldFactor > 0)) return 0;
  return Math.round(rawGrams * yieldFactor);
}

/**
 * Build a log entry from a food and an amount.
 *   makeEntry(food, { grams, meal, at, qty, portionLabel, id })
 */
export function makeEntry(food, { grams, meal, at = null, qty = null, portionLabel = null, id }) {
  const per100 = {};
  for (const k of KEYS) if (Number.isFinite(food.per100[k])) per100[k] = food.per100[k];
  for (const k of ['kcal', 'protein', 'fat', 'carbs']) if (!(k in per100)) per100[k] = 0;
  const entry = {
    id, foodId: food.id || null, name: food.name, brand: food.brand || '', meal, grams,
    per100, source: food.source || 'custom', at,
  };
  if (portionLabel) entry.portionLabel = portionLabel;
  if (qty) entry.qty = qty;
  if (Number.isFinite(food.costPer100) && food.costPer100 > 0) entry.cost = Math.round(food.costPer100 * grams) / 100;
  return entry;
}

/**
 * A "quick add": the user types totals, not a food. Stored as 100 g of a
 * pseudo-food whose per-100 values are those totals, so every sum still works.
 */
export function quickEntry({ name = 'Quick add', kcal = 0, protein = 0, fat = 0, carbs = 0, meal, at = null, id }) {
  const macros = { protein: Math.max(0, fin(protein)), fat: Math.max(0, fin(fat)), carbs: Math.max(0, fin(carbs)) };
  const energy = kcal > 0 ? kcal : kcalFromMacros(macros);
  return {
    id, foodId: null, name: String(name || 'Quick add').slice(0, 120), brand: '', meal, grams: 100,
    per100: { kcal: Math.round(energy), ...macros }, source: 'quick', at, quick: true,
  };
}

/**
 * A recipe becomes a Food.
 *   ingredients: [{ food, grams }]
 *   cookedGrams: weight of the finished dish (defaults to the raw total)
 *   servings:    how many portions it makes (adds a "1 serving" portion)
 */
export function recipeToFood({ id, name, ingredients, cookedGrams: cooked = null, servings = 1 }) {
  const entries = (ingredients || []).filter((i) => i && i.food && i.grams > 0).map((i) => ({ per100: i.food.per100, grams: i.grams }));
  const rawGrams = entries.reduce((s, e) => s + e.grams, 0);
  const finalGrams = cooked > 0 ? cooked : rawGrams;
  const totals = zeroTotals();
  const known = {};
  for (const k of OPTIONAL) known[k] = entries.length > 0;
  for (const e of entries) {
    const a = amountOf(e.per100, e.grams);
    for (const k of KEYS) totals[k] += fin(a[k]);
    for (const k of OPTIONAL) if (!Number.isFinite(e.per100[k])) known[k] = false;
  }
  const per100 = {};
  const f = finalGrams > 0 ? 100 / finalGrams : 0;
  for (const k of ['kcal', 'protein', 'fat', 'carbs']) per100[k] = k === 'kcal' ? Math.round(totals[k] * f) : r1(totals[k] * f);
  // An optional nutrient is reported only when every ingredient has it.
  for (const k of OPTIONAL) if (known[k]) per100[k] = k === 'sodiumMg' ? Math.round(totals[k] * f) : r1(totals[k] * f);
  const n = Math.max(1, Math.round(fin(servings)) || 1);
  let cost = 0;
  let costKnown = entries.length > 0;
  for (const i of ingredients || []) {
    if (!i || !i.food || !(i.grams > 0)) continue;
    if (Number.isFinite(i.food.costPer100) && i.food.costPer100 > 0) cost += (i.food.costPer100 * i.grams) / 100;
    else costKnown = false;
  }
  return {
    id, name: String(name || 'Recipe').slice(0, 120), brand: '', source: 'recipe', per100,
    portions: finalGrams > 0 ? [{ label: n === 1 ? 'Whole recipe' : '1 serving', grams: Math.round((finalGrams / n) * 10) / 10 }] : [],
    liquid: false, ingredients: (ingredients || []).filter((i) => i && i.food).map((i) => i.food.name).join(', '), categories: '',
    yieldFactor: null, costPer100: costKnown && finalGrams > 0 ? Math.round((cost / finalGrams) * 10000) / 100 : null,
  };
}

/** Calories and protein still open against today's targets (never negative). */
export function remaining(totals, targets) {
  const left = (target, got) => (Number.isFinite(target) ? Math.max(0, Math.round(target - fin(got))) : null);
  return {
    kcal: left(targets.kcal, totals.kcal),
    protein: left(targets.proteinG, totals.protein),
    fat: left(targets.fatG, totals.fat),
    carbs: left(targets.carbsG, totals.carbs),
    fiber: left(targets.fiberG, totals.fiber),
  };
}
