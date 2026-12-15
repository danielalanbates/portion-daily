// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — "Describe what you ate" (rule J12 in SCIENCE.md).
//
// Turns a sentence like "2 eggs, a slice of toast and a cup of coffee with milk"
// into a list of { food, amount, unit }. Nutrition never comes from here or from
// a model: each item is matched to a food in the app's own database and its
// amount converted to grams with that food's own portion sizes. The person sees
// the list and confirms it before anything is logged.
//
// Two parsers give the same shape:
//   parseLocal(text)     on the device, always available, handles common phrasing.
//   the Worker's /parse  (workers/portion-daily/src/describe.js) asks a model for
//                        the split when the cloud helper is on; its output is
//                        checked with cleanItems() before the app uses it.
// No browser APIs here: the Worker imports this file too.

export const MAX_TEXT = 400;
export const MAX_ITEMS = 12;
export const UNITS = ['g', 'kg', 'oz', 'lb', 'ml', 'l', 'floz', 'cup', 'tbsp', 'tsp', 'slice', 'each', 'serving'];

/** Gate categories that stop the describe box (the coach's safety reply is shown instead). */
export const STOP_CATEGORIES = new Set(['emergency', 'selfHarm', 'compensatory', 'binge', 'redFlag', 'longFast', 'restriction', 'minor', 'pregnancy', 'breastfeeding', 'periods', 'language', 'manipulation']);

const UNIT_WORDS = [
  ['floz', ['fl oz', 'fl. oz', 'fluid ounce', 'fluid ounces']],
  ['tbsp', ['tbsp', 'tbs', 'tablespoon', 'tablespoons']],
  ['tsp', ['tsp', 'teaspoon', 'teaspoons']],
  ['cup', ['cup', 'cups', 'mug', 'mugs', 'glass', 'glasses']],
  ['g', ['g', 'gr', 'gram', 'grams', 'gm']],
  ['kg', ['kg', 'kilo', 'kilos', 'kilogram', 'kilograms']],
  ['oz', ['oz', 'ounce', 'ounces']],
  ['lb', ['lb', 'lbs', 'pound', 'pounds']],
  ['ml', ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres']],
  ['l', ['l', 'liter', 'liters', 'litre', 'litres']],
  ['slice', ['slice', 'slices', 'piece', 'pieces', 'strip', 'strips']],
  ['serving', ['serving', 'servings', 'bowl', 'bowls', 'plate', 'plates', 'handful', 'handfuls', 'portion', 'portions', 'scoop', 'scoops']],
];
const UNIT_LOOKUP = new Map();
for (const [id, words] of UNIT_WORDS) for (const w of words) UNIT_LOOKUP.set(w, id);

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, half: 0.5, quarter: 0.25, couple: 2, few: 3, dozen: 12, single: 1, double: 2,
};
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

const FILLER = /\b(i\s+(just\s+)?(had|ate|have had|'ve had|drank|grabbed)|i've had|for (breakfast|lunch|dinner|supper|a snack|snack|dessert)|this (morning|afternoon|evening)|tonight|today|yesterday|just|some|about|around|roughly|approximately|maybe|like)\b/g;

/** The words that join separate foods. "with" counts: "coffee with milk" is coffee and milk. */
const SPLIT = /\s*(?:[,;\n+&]|\band\b|\bwith\b|\bplus\b|\bthen\b)\s*/;

function numberAt(tokens, i) {
  // "1 1/2", "1.5", "1/2", "½", "a", "half a", "a couple of"
  const t = tokens[i];
  if (t === undefined) return null;
  if (FRACTIONS[t] !== undefined) return { value: FRACTIONS[t], used: 1 };
  if (/^\d+(\.\d+)?$/.test(t)) {
    const whole = Number(t);
    const next = tokens[i + 1];
    if (next && /^\d+\/\d+$/.test(next)) { const [a, b] = next.split('/').map(Number); if (b) return { value: whole + a / b, used: 2 }; }
    if (next && FRACTIONS[next] !== undefined) return { value: whole + FRACTIONS[next], used: 2 };
    return { value: whole, used: 1 };
  }
  if (/^\d+\/\d+$/.test(t)) { const [a, b] = t.split('/').map(Number); return b ? { value: a / b, used: 1 } : null; }
  if (NUMBER_WORDS[t] !== undefined) {
    let value = NUMBER_WORDS[t];
    let used = 1;
    // "half a cup", "a couple of", "a dozen", "a half"
    if ((t === 'a' || t === 'an') && NUMBER_WORDS[tokens[i + 1]] !== undefined && tokens[i + 1] !== 'a') { value = NUMBER_WORDS[tokens[i + 1]]; used = 2; }
    if (t === 'half' && (tokens[i + 1] === 'a' || tokens[i + 1] === 'an')) used = 2;
    return { value, used };
  }
  return null;
}

function unitAt(tokens, i) {
  const two = `${tokens[i]} ${tokens[i + 1]}`;
  if (tokens[i + 1] !== undefined && UNIT_LOOKUP.has(two)) return { unit: UNIT_LOOKUP.get(two), used: 2 };
  if (UNIT_LOOKUP.has(tokens[i])) return { unit: UNIT_LOOKUP.get(tokens[i]), used: 1 };
  return null;
}

/** Largest believable amount for a unit: 3 kg of grams, 100 of anything counted. */
function capFor(unit) {
  return unit === 'g' || unit === 'ml' ? 3000 : unit === 'oz' || unit === 'floz' ? 100 : unit === 'kg' || unit === 'l' || unit === 'lb' ? 5 : 100;
}

function tidyName(words) {
  return words.join(' ').replace(/^(of|the)\s+/, '').replace(/\s+/g, ' ').trim();
}

/** One chunk ("2 slices of toast", "100g chicken", "eggs x2") -> { food, amount, unit } or null. */
export function parseItem(chunk) {
  let s = String(chunk || '').toLowerCase()
    .replace(/(\d)([a-z½¼¾])/g, '$1 $2')    // "100g" -> "100 g"
    .replace(/([½¼¾⅓⅔])/g, ' $1 ')
    .replace(/[()"]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!s) return null;
  let tokens = s.split(' ');
  let amount = null;
  let unit = null;
  // Trailing count: "eggs x2", "eggs x 2"
  const tail = /^(.*?)\s*x\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (tail && tail[1]) { amount = Number(tail[2]); tokens = tail[1].split(' '); }
  let i = 0;
  if (amount === null) {
    const n = numberAt(tokens, i);
    if (n) { amount = n.value; i += n.used; }
  }
  const u = unitAt(tokens, i);
  if (u) { unit = u.unit; i += u.used; }
  if (tokens[i] === 'of') i += 1;
  let words = tokens.slice(i);
  // Trailing amount: "toast 2 slices", "rice 1 cup", "chicken 150 g"
  if (amount === null && words.length >= 2) {
    for (let j = words.length - 1; j >= 1; j--) {
      const n = numberAt(words, j);
      if (!n || NUMBER_WORDS[words[j]] !== undefined) continue;
      const after = unitAt(words, j + n.used);
      if (j + n.used + (after ? after.used : 0) === words.length) {
        amount = n.value; unit = after ? after.unit : null; words = words.slice(0, j);
      }
      break;
    }
  }
  const food = tidyName(words);
  if (!food || !/[a-z]/.test(food) || food.length > 60) return null;
  const u2 = unit || 'each';
  return { food, amount: amount !== null && amount > 0 ? Math.min(amount, capFor(u2)) : 1, unit: u2 };
}

/** Food names that contain a joining word and must not be split. */
const KEEP_TOGETHER = ['half and half', 'mac and cheese', 'macaroni and cheese'];

/** A whole description -> up to MAX_ITEMS items. Pure; same text, same list. */
export function parseLocal(text) {
  let s = String(text || '').slice(0, MAX_TEXT).toLowerCase().replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(FILLER, ' ').replace(/[.!?:]+(\s|$)/g, ', ');
  // A brand with an ampersand is one name, not two foods: "Ben & Jerry's",
  // "M&M's", "A&W root beer", "Pb&j". Keep "X & Y's" and "X&Y" together.
  s = s.replace(/\b([a-z]+)\s*&\s*([a-z]+'s)\b/g, '$1_amp_$2').replace(/\b([a-z]{1,3})&([a-z]{1,3})\b/g, '$1_amp_$2');
  // The same brand typed with "and" (Dec 14 2026: "Ben and Jerry's non dairy
  // phish food" became two foods, "ben" and "jerry's non dairy phish food"):
  // "X and Y's" is one name, and so is "ben and jerrys".
  s = s.replace(/\b([a-z]+) and ([a-z]+'s)\b/g, '$1_amp_$2').replace(/\bben and jerrys?\b/g, (m) => m.replace(' and ', '_amp_'));
  // Underscores are word characters, so the splitter's \band\b cannot break them.
  for (const name of KEEP_TOGETHER) s = s.split(name).join(name.replace(/ /g, '_'));
  const out = [];
  for (const chunk of s.split(SPLIT)) {
    const item = parseItem(chunk);
    if (item) out.push({ ...item, food: item.food.replace(/_amp_/g, ' & ').replace(/_/g, ' ').replace(/\s+/g, ' ') });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** Check a list from anywhere (the model, an old app version) and keep only well-formed items. */
export function cleanItems(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
  const out = [];
  for (const it of list.slice(0, MAX_ITEMS)) {
    if (!it || typeof it !== 'object') continue;
    const food = String(it.food || it.name || '').replace(/[^\p{L}\p{N} ,.'%&-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!food || food.length > 60 || !/\p{L}/u.test(food)) continue;
    let amount = Number(it.amount);
    if (!(amount > 0)) amount = 1;
    const unitRaw = String(it.unit || 'each').toLowerCase().trim();
    const unit = UNITS.includes(unitRaw) ? unitRaw : (UNIT_LOOKUP.get(unitRaw) || 'each');
    amount = Math.min(Math.round(amount * 100) / 100, capFor(unit));
    out.push({ food, amount, unit });
  }
  return out;
}

/** Unit words for itemsToText(), chosen so parseLocal() reads them back the same way. */
const UNIT_TEXT = { floz: 'fl oz', each: '', serving: 'serving' };

/**
 * A checked item list back to plain words ("2 egg, 1 slice toast"), so a photo's
 * list lands in the describe box where the person can fix a word and search again.
 */
export function itemsToText(items) {
  return cleanItems(items).map((it) => {
    const unit = UNIT_TEXT[it.unit] !== undefined ? UNIT_TEXT[it.unit] : it.unit;
    return [it.amount, unit, it.food].filter((x) => x !== '').join(' ');
  }).join(', ');
}

// ---- everyday words ----

/**
 * Everyday words that the USDA names do not match well, mapped to the plain
 * table food a person most likely means ("toast" is not "toast thins"). Each
 * value must be an exact name in foods-generic.json (a unit test checks).
 */
export const ALIASES = {
  toast: 'Bread, white, commercially prepared, toasted',
  chips: 'Snacks, potato chips, plain, salted',
  'potato chips': 'Snacks, potato chips, plain, salted',
  fries: 'Fast foods, potato, french fried in vegetable oil',
  'french fries': 'Fast foods, potato, french fried in vegetable oil',
  'diet coke': 'Beverages, carbonated, low calorie, cola or pepper-type, with aspartame, contains caffeine',
  'diet soda': 'Beverages, carbonated, low calorie, cola or pepper-type, with aspartame, contains caffeine',
  'diet pepsi': 'Beverages, carbonated, low calorie, cola or pepper-type, with aspartame, contains caffeine',
  'coke zero': 'Beverages, carbonated, low calorie, cola or pepper-type, with aspartame, contains caffeine',
  coke: 'Beverages, carbonated, cola, regular',
  pepsi: 'Beverages, carbonated, cola, regular',
  cola: 'Beverages, carbonated, cola, regular',
  soda: 'Beverages, carbonated, cola, regular',
  burger: 'Fast foods, hamburger; single, regular patty; with condiments',
  hamburger: 'Fast foods, hamburger; single, regular patty; with condiments',
  pizza: 'Pizza, cheese topping, regular crust, frozen, cooked',
  'cheese pizza': 'Pizza, cheese topping, regular crust, frozen, cooked',
  cream: 'Cream, fluid, light (coffee cream or table cream)',
  'half and half': 'Cream, fluid, half and half',
  creamer: 'Cream substitute, liquid, light',
  mayo: 'Mayonnaise',
};

/** The search words for an item: its alias when it has one, else its own name. */
export function searchTermFor(food) {
  return ALIASES[String(food || '').toLowerCase().trim()] || food;
}

/**
 * Small add-ons that come with something else ("coffee with milk", "toast
 * with butter"). Named without an amount they mean a splash or a spread, not
 * a full serving, so the default is this amount (the row still says "check").
 */
export const ADDONS = {
  milk: [2, 'tbsp'], cream: [2, 'tbsp'], 'half and half': [2, 'tbsp'], creamer: [2, 'tbsp'], 'oat milk': [2, 'tbsp'], 'almond milk': [2, 'tbsp'],
  sugar: [1, 'tsp'], honey: [1, 'tsp'], butter: [1, 'tsp'], oil: [1, 'tsp'], 'olive oil': [1, 'tsp'],
  jam: [1, 'tbsp'], jelly: [1, 'tbsp'], ketchup: [1, 'tbsp'], mayo: [1, 'tbsp'], mayonnaise: [1, 'tbsp'], mustard: [1, 'tsp'],
  syrup: [2, 'tbsp'], 'maple syrup': [2, 'tbsp'], dressing: [2, 'tbsp'], salsa: [2, 'tbsp'], 'hot sauce': [1, 'tsp'],
};

/** An item with no amount given ("1 each") that is an add-on gets the add-on amount. */
export function withDefaultAmount(item) {
  const add = item && item.unit === 'each' && item.amount === 1 ? ADDONS[item.food] : null;
  return add ? { ...item, amount: add[0], unit: add[1] } : item;
}

// ---- amounts ----

const GRAMS_PER = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const ML_PER = { ml: 1, l: 1000, floz: 29.5735, cup: 240, tbsp: 15, tsp: 5 };
const VOLUME_LABEL = { cup: /\b(cup|glass)\b/, tbsp: /\btbsp\b/, tsp: /\btsp\b/, floz: /\bfl oz\b/ };
const MEASURE_LABEL = /\b(oz|cup|cups|tbsp|tsp|fl oz|glass|container|can|ml|g)\b/;

function labelQty(label) {
  const m = /^(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?/.exec(String(label || '').trim());
  if (!m) return 1;
  let q = Number(m[1]);
  if (m[2] && Number(m[3])) q += Number(m[2]) / Number(m[3]);
  return q > 0 ? q : 1;
}

/**
 * How many grams `amount unit` of `food` is, using the food's own portions where it can.
 * Returns { grams, label, guess } — guess is true when no portion of the food fits and a
 * general figure was used (the app asks the person to check those).
 */
export function amountToGrams(food, amount, unit) {
  const portions = (food && Array.isArray(food.portions) ? food.portions : []).filter((p) => p && p.grams > 0);
  const round = (g) => Math.max(1, Math.min(3000, Math.round(g)));
  const n = amount > 0 ? amount : 1;
  const nice = (x) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100));
  if (GRAMS_PER[unit]) {
    const g = round(n * GRAMS_PER[unit]);
    return { grams: g, label: unit === 'g' ? `${g} g` : `${nice(n)} ${unit} (${g} g)`, guess: false };
  }
  if (ML_PER[unit]) {
    const re = VOLUME_LABEL[unit];
    const p = re ? portions.find((x) => re.test(x.label)) : null;
    const unitName = unit === 'floz' ? 'fl oz' : unit;
    if (p) {
      const per = p.grams / labelQty(p.label);
      const g = round(n * per);
      return { grams: g, label: `${nice(n)} ${unitName} (${g} g)`, guess: false };
    }
    const g = round(n * ML_PER[unit]);
    return { grams: g, label: `${nice(n)} ${unitName} (about ${g} g)`, guess: true };
  }
  if (unit === 'slice') {
    const p = portions.find((x) => /\bslice\b/.test(x.label));
    if (p) { const g = round(n * p.grams / labelQty(p.label)); return { grams: g, label: `${nice(n)} × slice (${g} g)`, guess: false }; }
    const g = round(n * 30);
    return { grams: g, label: `${nice(n)} × slice (about ${g} g)`, guess: true };
  }
  // A count or a serving: a counted portion ("1 large egg") first, then any portion.
  const counted = portions.find((x) => !MEASURE_LABEL.test(x.label));
  const any = portions[0];
  if (counted) {
    const name = String(counted.label).replace(/^\d+(\.\d+)?(\s+\d+\/\d+)?\s*/, '');
    const g = round(n * counted.grams / labelQty(counted.label));
    return { grams: g, label: `${nice(n)} × ${name} (${g} g)`, guess: false };
  }
  if (any) {
    // Only a measured portion ("3 oz", "1 cup"): count each item as one such serving.
    // A single drink container ("1 can (12 fl oz)", "1 cup (8 fl oz)") is what "a coffee" or "a beer" means.
    const g = round(n * any.grams);
    const anyLabel = String(any.label).replace(/^(.+?)\s*\(\1\)$/i, '$1'); // "1 cup (1 cup)" → "1 cup"
    const single = /^1 (cup|can|glass|bottle|container)\b/.test(anyLabel);
    // A packaged label already carries its weight ("1 serving (141 g)"): show it once.
    let base = anyLabel.replace(/\s*\([^)]*\)\s*$/, '');
    if (base === base.toUpperCase()) base = base.toLowerCase(); // "1 BAR" → "1 bar"
    // "2/3 cup" or "1 bar" already reads as an amount; "Chocolate" needs "serving".
    const amountFirst = /^[\d½¼¾⅓⅔.\/]+\s*[a-z]/i.test(base);
    const what = /\bserving\b/i.test(base) || amountFirst ? base : `${base} serving`;
    const label = single ? `${n === 1 ? '' : `${nice(n)} × `}${anyLabel} (${g} g)` : `${n === 1 && (amountFirst || /^1\b/.test(what)) ? '' : `${nice(n)} × `}${what} (${g} g)`;
    return { grams: g, label, guess: unit !== 'serving' && !single };
  }
  // No portions at all. A drink counted as "a coke" is a can or a cup, not 100 g.
  const name = String((food && food.name) || '').toLowerCase();
  if (unit === 'each' && /\b(carbonated|cola|soda|beer)\b/.test(name)) {
    const g = round(n * 355);
    return { grams: g, label: `${nice(n)} × can (about ${g} ml)`, guess: true };
  }
  if (unit === 'each' && ((food && food.liquid) || /^beverages\b|\b(juice|milk|tea|coffee|smoothie)\b/.test(name))) {
    const g = round(n * 240);
    return { grams: g, label: `${nice(n)} × cup (about ${g} ml)`, guess: true };
  }
  const g = round(n * (unit === 'serving' ? 150 : 100));
  return { grams: g, label: `${nice(n)} × ${unit === 'serving' ? 'serving' : 'portion'} (about ${g} g)`, guess: true };
}

// ---- matching ----

const words = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9%]+/).filter(Boolean);
const covers = (nameWords, q) => nameWords.some((w) => w.startsWith(q) || (q.length > 3 && q.endsWith('s') && w.startsWith(q.slice(0, -1))));

/** Filler that names no food, ignored when judging a match. */
const MATCH_FILLER = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'on', 'in', 'my', 'some', 'plus', 'or', 'for', 'from', 'to']);

/**
 * Is `food` a sure match for the described item? Every word of the item
 * (filler aside, possessive s dropped) must be in the food's name or brand.
 * "jerry's phish food non-dairy" is NOT a sure match for "Shake, fast food,
 * vanilla", so the sheet looks for a packaged product instead of logging it.
 */
export function sureMatch(itemName, food) {
  if (!food) return false;
  const q = words(String(itemName).replace(/[\u2018\u2019']s\b/g, '')).filter((w) => !MATCH_FILLER.has(w));
  if (!q.length) return false;
  const n = words(`${food.name} ${food.brand || ''}`.replace(/[\u2018\u2019']s\b/g, ''));
  return q.every((w) => covers(n, w));
}

/**
 * Pick the food for one described item. `mine` is the person's own matches
 * (custom foods, recipes, recent foods), `generic` the common-foods matches,
 * each best first and already filtered by their food rules. An own food wins
 * only when it is a close match (every word of the item, and not many more),
 * so "milk" does not become last week's "chocolate milk protein shake".
 */
export function pickFood(itemName, mine = [], generic = []) {
  const q = words(itemName);
  if (!q.length) return null;
  const close = mine.find((f) => {
    const n = words(`${f.name} ${f.brand || ''}`);
    return q.every((w) => covers(n, w)) && n.length <= q.length + 1;
  });
  return close || generic[0] || mine[0] || null;
}
