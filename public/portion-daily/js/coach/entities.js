// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — pulling the useful pieces out of a chat message: amounts,
// a body weight, water, a meal name, a day, and a list of foods. Plain
// pattern matching: nothing here guesses a nutrition value. Foods are looked
// up in the food tables afterwards, and the user confirms before anything is
// logged.

import { lbToKg, ozToG, flOzToMl } from '../engine/units.js';

const WORD_NUMBERS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  half: 0.5, 'a half': 0.5, 'half a': 0.5, 'half an': 0.5, quarter: 0.25, 'a quarter': 0.25, couple: 2, 'a couple': 2, 'a couple of': 2, few: 3, 'a few': 3, some: 1, another: 1,
};
const NUM = '(\\d+(?:[.,]\\d+)?(?:\\s*\\/\\s*\\d+)?)';

function toNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  if (s in WORD_NUMBERS) return WORD_NUMBERS[s];
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null;
  const n = Number(s.replace(/(\d),(\d{3})\b/g, '$1$2').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** A body weight in kg, or null. Bare numbers use the user's unit. "14 st 3" and "14 stone 3 lb" work. */
export function parseWeight(text, defaultUnit = 'kg') {
  const t = String(text || '').toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2');
  const st = t.match(new RegExp(`${NUM}\\s*(?:st|stone)s?\\b(?:\\s*(?:and\\s*)?${NUM}\\s*(?:lb|lbs|pounds?)?)?`));
  if (st) {
    const kg = lbToKg(toNumber(st[1]) * 14 + (st[2] ? toNumber(st[2]) : 0));
    return kg > 0 ? kg : null;
  }
  const m = t.match(new RegExp(`${NUM}\\s*(kg|kgs|kilos?|kilograms?|lb|lbs|pounds?)\\b`)) || t.match(new RegExp(`${NUM}`));
  if (!m) return null;
  const value = toNumber(m[1]);
  if (!(value > 0)) return null;
  const unit = m[2] ? (/^k/.test(m[2]) ? 'kg' : 'lb') : defaultUnit;
  return unit === 'lb' ? lbToKg(value) : value;
}

const WATER_UNITS = [
  [/^(ml|millilitres?|milliliters?)$/, 1], [/^(l|litres?|liters?)$/, 1000], [/^(oz|ounces?|fl oz|floz)$/, flOzToMl(1)],
  [/^(cups?)$/, 240], [/^(glass|glasses)$/, 250], [/^(bottles?)$/, 500], [/^(pints?)$/, 473],
];

/** An amount of water in ml, or null. */
export function parseWater(text, defaultUnit = 'ml') {
  const t = String(text || '').toLowerCase();
  const m = t.match(new RegExp(`(${NUM}|\\b(?:a|an|one|two|three|four|five|six|another|half a|a couple of)\\b)\\s*(big |large |small |more )?(ml|millilitres?|milliliters?|l|litres?|liters?|oz|ounces?|fl oz|floz|cups?|glass|glasses|bottles?|pints?)\\b`));
  if (m) {
    const qty = toNumber(m[2] || m[1]);
    const unit = m[4];
    const per = (WATER_UNITS.find(([re]) => re.test(unit)) || [null, null])[1];
    const size = m[3] && /big|large/.test(m[3]) ? 1.5 : m[3] && /small/.test(m[3]) ? 0.6 : 1;
    if (qty > 0 && per) return Math.round(qty * per * size);
  }
  const bare = t.match(new RegExp(`\\b${NUM}\\b`));
  if (bare && /water/.test(t)) {
    const v = toNumber(bare[1]);
    if (v > 0) return Math.round(defaultUnit === 'floz' || defaultUnit === 'oz' ? flOzToMl(v) : v);
  }
  return null;
}

const MEAL_WORDS = [
  [/\b(breakfast|brekkie|brekky|this morning|morning)\b/, ['breakfast']],
  [/\b(lunch|midday|noon)\b/, ['lunch']],
  [/\b(dinner|supper|tea|evening meal|tonight|this evening)\b/, ['dinner', 'supper', 'tea']],
  [/\b(snacks?|snacked|dessert|pudding|elevenses)\b/, ['snack', 'dessert']],
];

/** Which of the user's meals does the message name? Returns the meal's own name, or null. */
export function parseMeal(text, mealNames = []) {
  const t = String(text || '').toLowerCase();
  for (const name of mealNames) if (name && new RegExp(`\\b${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) return name;
  for (const [re, keys] of MEAL_WORDS) {
    if (!re.test(t)) continue;
    const hit = mealNames.find((n) => keys.some((k) => n.toLowerCase().includes(k)));
    if (hit) return hit;
  }
  return null;
}

/** 'today' | 'yesterday' | null. */
export function parseDay(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(yesterday|last night|last evening)\b/.test(t)) return 'yesterday';
  if (/\b(today|tonight|this morning|this afternoon|this evening|just now|just)\b/.test(t)) return 'today';
  return null;
}

/** "add 300 calories", "quick add 250 kcal" → 300 (kcal), else null. */
export function parseQuickEnergy(text) {
  const t = String(text || '').toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2');
  const m = t.match(new RegExp(`^\\s*(?:please\\s+)?(?:quick\\s*add|add|log|record|enter)\\s+${NUM}\\s*(kcal|cals?|calories?|kj)\\b`));
  if (!m) return null;
  const v = toNumber(m[1]);
  if (!(v > 0)) return null;
  return m[2] === 'kj' ? Math.round(v / 4.184) : Math.round(v);
}

// Units for foods. grams: a fixed weight; otherwise the food's own portion (or a default) decides.
const FOOD_UNITS = [
  ['g', /^(g|gram|grams|gm|gms)$/, 1], ['kg', /^(kg|kilo|kilos)$/, 1000], ['oz', /^(oz|ounce|ounces)$/, ozToG(1)], ['lb', /^(lb|lbs|pound|pounds)$/, ozToG(16)],
  ['ml', /^(ml)$/, 1], ['cup', /^(cup|cups)$/, null], ['tbsp', /^(tbsp|tablespoon|tablespoons|tbs)$/, null], ['tsp', /^(tsp|teaspoon|teaspoons)$/, null],
  ['slice', /^(slice|slices)$/, null], ['piece', /^(piece|pieces|pc|pcs)$/, null], ['bowl', /^(bowl|bowls)$/, null], ['plate', /^(plate|plates)$/, null],
  ['glass', /^(glass|glasses)$/, null], ['can', /^(can|cans|tin|tins)$/, null], ['bottle', /^(bottle|bottles)$/, null], ['handful', /^(handful|handfuls)$/, null],
  ['serving', /^(serving|servings|portion|portions|helping|helpings)$/, null], ['scoop', /^(scoop|scoops)$/, null], ['stick', /^(stick|sticks)$/, null], ['bar', /^(bar|bars)$/, null],
  ['bag', /^(bag|bags|packet|packets|pack|packs)$/, null], ['pint', /^(pint|pints)$/, null],
];

const LEAD_IN = /^(?:(?:ok|okay|so|and|also|then|please|hey|hi|coach)[ ,]+)*(?:(?:can|could) you )?(?:please )?(?:i (?:just |also |then )?(?:had|ate|have had|have eaten|have just had|drank|snacked on|finished|cooked|made|grabbed)|i'?ve (?:just |also )?(?:had|eaten)|just (?:had|ate|finished|drank)|(?:log|add|record|track|enter|put down|put in|write down|note)(?: that i (?:had|ate))?|ate|had|drank|for (?:\w+ )?i (?:had|ate)|(?:my |today'?s |tonight'?s )?(?:\w+ )?was|it was)\b[ :,]*/;
const TRAILERS = /\b(?:for|to|at|as|in|with my|during)\s+(?:my |the |a |an )?(?:breakfast|brekkie|lunch|dinner|supper|tea|snacks?|dessert|pudding)\b|\b(?:today|tonight|yesterday|last night|this (?:morning|afternoon|evening)|just now|earlier|please|thanks|thank you|again)\b/g;

/**
 * The foods named in a message: [{ qty, unit, grams, name, raw }].
 *   "2 eggs and a slice of toast"      → [{ qty: 2, unit: null, name: 'eggs' }, { qty: 1, unit: 'slice', name: 'toast' }]
 *   "150 g of chicken breast with rice" → [{ qty: 150, unit: 'g', grams: 150, name: 'chicken breast' }, { qty: 1, unit: null, name: 'rice' }]
 * `grams` is set only when the user gave a weight.
 */
export function parseFoodItems(text) {
  let t = String(text || '').toLowerCase().normalize('NFKC').replace(/[‘’]/g, "'").replace(/(\d),(\d{3})\b/g, '$1$2');
  t = t.replace(/[.!?]+$/g, '').trim();
  t = t.replace(/^(?:(?:breakfast|brekkie|lunch|dinner|supper|tea|snacks?)\s*(?:was|:|=|-)\s*)/, '');
  t = t.replace(/^for (?:my |the )?(?:breakfast|brekkie|lunch|dinner|supper|tea|a snack|snacks?)[ ,]+/, '');
  t = t.replace(LEAD_IN, '');
  t = t.replace(TRAILERS, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const parts = t.split(/\s*(?:,|;|\+|&|\band\b|\bplus\b|\bwith\b|\balong with\b|\bthen\b|\bfollowed by\b)\s*/).map((p) => p.trim()).filter(Boolean);
  const items = [];
  for (const part of parts) {
    let rest = part.replace(/^(?:some|about|around|roughly|approx(?:imately)?|like|maybe)\s+/, '');
    let qty = 1;
    let explicit = false;
    const lead = rest.match(new RegExp(`^(?:${NUM}|(half an?|a half|a quarter|a couple of|a couple|a few|another|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|some))\\s*(?:x\\s+)?`));
    if (lead && (lead[1] || /\s$/.test(lead[0]) || lead[0].length === rest.length)) {
      const n = toNumber(lead[1] || lead[2]);
      if (n !== null && n > 0) { qty = n; explicit = !!lead[1] || !['a', 'an', 'some', 'another'].includes(lead[2]); rest = rest.slice(lead[0].length); }
    }
    let unit = null;
    let grams = null;
    const um = rest.match(/^([a-z]+)\b\s*(?:of\s+)?/);
    if (um) {
      const found = FOOD_UNITS.find(([, re]) => re.test(um[1]));
      // "2 bars" alone is a food, not a unit of something else.
      if (found && rest.length > um[0].length) {
        unit = found[0];
        if (found[2] !== null) grams = Math.round(qty * found[2] * 10) / 10;
        rest = rest.slice(um[0].length);
      }
    }
    const name = rest.replace(/^(?:of|the|my|a|an)\s+/, '').replace(/\s+/g, ' ').trim();
    if (!name || name.length < 2 || /^(it|that|this|them|those|something|stuff|food|a lot|lots|too much|everything|nothing)$/.test(name)) continue;
    items.push({ qty, explicit, unit, grams, name, raw: part });
  }
  return items.slice(0, 8);
}

/** Grams for a parsed item given the matched food's own portions. Returns { grams, label, guessed }. */
export function gramsForItem(item, food) {
  if (Number.isFinite(item.grams)) return { grams: item.grams, label: `${item.grams} g`, guessed: false };
  const portions = (food && food.portions) || [];
  const DEFAULTS = { cup: 240, tbsp: 15, tsp: 5, slice: 30, piece: 50, bowl: 250, plate: 350, glass: 250, can: 330, bottle: 500, handful: 30, serving: 100, scoop: 30, stick: 20, bar: 45, bag: 30, pint: 473, ml: 1 };
  if (item.unit) {
    const p = portions.find((x) => x.label && x.label.toLowerCase().includes(item.unit));
    if (p && p.grams > 0) return { grams: Math.round(item.qty * p.grams), label: `${item.qty} × ${p.label}`, guessed: false };
    if (item.unit === 'ml') return { grams: Math.round(item.qty), label: `${item.qty} ml`, guessed: false };
    return { grams: Math.round(item.qty * DEFAULTS[item.unit]), label: `${item.qty} ${item.unit}`, guessed: true };
  }
  const first = portions.find((x) => x.grams > 0);
  if (first) return { grams: Math.round(item.qty * first.grams), label: `${item.qty} × ${first.label}`, guessed: false };
  return { grams: Math.round(item.qty * 100), label: `${Math.round(item.qty * 100)} g`, guessed: true };
}
