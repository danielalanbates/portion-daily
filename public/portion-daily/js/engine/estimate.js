// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — Quick add estimates (SCIENCE.md rule J18, added 2026-12-15).
//
// The owner asked (Dec 14 2026) that Quick add estimate calories and macros by
// itself, with its best effort, even if that takes a few seconds. The estimate
// is built item by item:
//   1. a food the app's own table matches surely (every word of the item) gives
//      the table's numbers, so they trace to a source;
//   2. an item the table cannot match surely (a restaurant dish, a product
//      without label numbers) takes the cloud model's own estimate, when the
//      cloud helper is on and the Worker answers;
//   3. with no cloud estimate, the table's closest match is used and marked
//      as a guess; an item with nothing at all is listed as missing.
// The numbers land in the Quick add fields, marked as an estimate, and nothing
// is logged until the person taps Add. Pure code: the Worker imports this file
// to check the model's reply, and the tests run it under Node.

import { cleanItems } from './describe.js';

/** Highest believable energy for one item, and for one Quick add, in kcal. */
export const ITEM_KCAL_MAX = 3000;
export const TOTAL_KCAL_MAX = 8000;
/** Highest believable grams of one macronutrient in one item. */
export const ITEM_MACRO_MAX = 400;

const r1 = (x) => Math.round(x * 10) / 10;
const fin = (x) => (Number.isFinite(x) ? x : 0);

/** Energy from macronutrients (Atwater 4/4/9), kcal. */
export function kcalOf({ protein = 0, carbs = 0, fat = 0 } = {}) {
  return 4 * fin(protein) + 4 * fin(carbs) + 9 * fin(fat);
}

/**
 * One item's numbers from the model, checked. Returns { kcal, protein, carbs,
 * fat } or null when the numbers are missing, negative or out of range. When
 * the stated energy and the energy from the macros disagree by more than 35%
 * (and the item is not a drink with alcohol, which carries 7 kcal per gram the
 * macros leave out), the macro energy is used, because three numbers that
 * agree are more likely right than one that does not.
 */
export function cleanNumbers(raw, food = '') {
  if (!raw || typeof raw !== 'object') return null;
  const n = (k) => { const v = Number(raw[k]); return Number.isFinite(v) && v >= 0 ? v : null; };
  let kcal = n('kcal') ?? n('calories');
  const protein = n('protein') ?? 0;
  const carbs = n('carbs') ?? n('carbohydrate') ?? 0;
  const fat = n('fat') ?? 0;
  if ([protein, carbs, fat].some((g) => g > ITEM_MACRO_MAX)) return null;
  const fromMacros = kcalOf({ protein, carbs, fat });
  if (kcal === null || kcal === 0) kcal = fromMacros;
  if (!(kcal > 0) || kcal > ITEM_KCAL_MAX) return null;
  const alcohol = /\b(beer|wine|ale|lager|cider|vodka|whisk(e)?y|rum|gin|tequila|bourbon|margarita|cocktail|sake|mimosa|sangria|seltzer)\b/i.test(food);
  if (!alcohol && fromMacros > 0 && Math.abs(kcal - fromMacros) / Math.max(kcal, fromMacros) > 0.35) kcal = fromMacros;
  return { kcal: Math.round(kcal), protein: r1(protein), carbs: r1(carbs), fat: r1(fat) };
}

/**
 * The model's whole reply, checked: { items: [{ food, amount, unit, kcal,
 * protein, carbs, fat }] }. Names and amounts go through the Describe
 * cleaner (cleanItems), so a strange reply can only become plain words and
 * numbers in range. Items whose numbers fail the checks keep their name and
 * amount without numbers, so the app can still look them up in its table.
 */
export function cleanEstimate(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
  const out = [];
  let total = 0;
  for (const it of list) {
    const [named] = cleanItems([it]);
    if (!named) continue;
    const nums = cleanNumbers(it, named.food);
    if (nums && total + nums.kcal <= TOTAL_KCAL_MAX) { total += nums.kcal; out.push({ ...named, ...nums }); }
    else out.push({ ...named });
    if (out.length >= 12) break;
  }
  return { items: out };
}

/**
 * Add up estimate parts into the four Quick add numbers. Each part is
 * { kcal, protein, carbs, fat } (any may be missing). Rounded the way the
 * fields show them: energy to whole kcal, macros to 0.1 g.
 */
export function sumParts(parts) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const p of parts || []) for (const k of Object.keys(t)) t[k] += fin(Number(p && p[k]));
  return { kcal: Math.round(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) };
}

/** A short line that says where the numbers came from, for the sheet: "Estimated from 2 foods: 1 from the food table, 1 AI estimate." */
export function sourceLine({ table = 0, packaged = 0, ai = 0, guess = 0, missing = [] } = {}) {
  const n = table + packaged + ai + guess;
  const bits = [];
  if (table) bits.push(`${table} from the food table`);
  if (packaged) bits.push(`${packaged} packaged food${packaged > 1 ? 's' : ''}`);
  if (ai) bits.push(`${ai} AI estimate${ai > 1 ? 's' : ''}`);
  if (guess) bits.push(`${guess} closest match${guess > 1 ? 'es' : ''}`);
  let s = n ? `Estimated from ${n} food${n > 1 ? 's' : ''}: ${bits.join(', ')}.` : '';
  if (missing.length) s += `${s ? ' ' : ''}No estimate for ${missing.join(', ')}.`;
  return s;
}
