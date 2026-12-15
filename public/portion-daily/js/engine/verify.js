// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — verified food data (SCIENCE.md rules Q1–Q8, added 2026-12-15).
//
// The owner: "Every food item needs a verified checkmark that is checked for
// accuracy. If the information for a food comes from the USDA it is probably
// accurate and can get the checkmark without examination. Anything that is
// user submitted has to be verified before adding it to the database."
//
// So a food carries the checkmark in exactly two cases:
//   1. its numbers are USDA FoodData Central's, unchanged (Q2); or
//   2. it passed the review: the arithmetic below (Q3), plus agreement with a
//      source that did not come from the person who typed it (Q4, Q5).
// Everything else is shown without the mark and says so. The decision is code
// (this file); the reading of a label photo is a model's, and a reviewer's
// approval must name what it was checked against (Q6).
//
// Pure: no DOM, no storage, no network. The app, the API Worker and the
// reviewer's tool all import this one file, so they cannot disagree.

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (v) => Math.round(v * 10) / 10;

// ---- Q1, Q2: which foods carry the mark ----

/** What a review may be based on (Q6). The key is stored with the food. */
export const REVIEW_METHODS = {
  'usda-label': 'the manufacturer\'s label filed with USDA',
  'label-photo': 'a photo of the nutrition label',
  'off-label-photo': 'the label photo on Open Food Facts',
  'manufacturer-site': 'the manufacturer\'s published nutrition facts',
};

const UNVERIFIED_TEXT = {
  off: 'Not verified yet: entered by volunteers at Open Food Facts. Compare the numbers with the package.',
  custom: 'Your own food: only you see it, and nobody has checked the numbers.',
  recipe: 'Your own recipe, worked out from its ingredients.',
  estimate: 'An estimate, not a measured value.',
};

/**
 * Does this food (or diary entry) carry the verified mark, and why?
 * Returns { verified, kind, text }: kind is 'usda' (the food table), 'label'
 * (a manufacturer's label filed with USDA), 'reviewed' (passed the review) or
 * null. `text` is the one line the food sheet shows.
 * @science Q1 Q2 Q6
 */
export function checkmark(food) {
  const source = food && !food.quick ? String(food.source || '') : '';
  if (source === 'usda') return { verified: true, kind: 'usda', text: 'Verified: USDA FoodData Central, the U.S. government\'s food composition data.' };
  if (source === 'fdc') return { verified: true, kind: 'label', text: 'Verified: the manufacturer\'s own label, as filed with USDA. Recipes change, so the package in your hand is the final word.' };
  if (source === 'checked') {
    const check = (food && food.check) || {};
    const what = REVIEW_METHODS[check.method] || 'its label';
    const when = /^\d{4}-\d{2}-\d{2}$/.test(String(check.on || '')) ? ` on ${check.on}` : '';
    return { verified: true, kind: 'reviewed', text: `Verified: checked against ${what}${when}. Recipes change, so the package in your hand is the final word.` };
  }
  return { verified: false, kind: null, text: UNVERIFIED_TEXT[source] || (food && food.quick ? 'A quick add: the numbers are yours or an estimate.' : UNVERIFIED_TEXT.custom) };
}

// ---- barcodes ----

/**
 * A barcode as 14 digits (GTIN-14), or null. Only a real barcode passes: 8 to
 * 14 digits whose last digit is the check digit of the others. Leading zeros
 * do not matter (a scanner adds one, a database drops them, and the check
 * digit is the same either way). A typed number that is off by one digit
 * fails, so a shared food cannot be filed under somebody else's product by a
 * slip.
 */
export function gtin(code) {
  const d = String(code ?? '').replace(/\D/g, '');
  if (d.length < 8 || d.length > 14 || /^0+$/.test(d)) return null;
  let sum = 0;
  for (let i = d.length - 2, weight = 3; i >= 0; i -= 1, weight = 4 - weight) sum += Number(d[i]) * weight;
  if ((10 - (sum % 10)) % 10 !== Number(d[d.length - 1])) return null;
  return d.padStart(14, '0');
}

// ---- Q3: arithmetic every record must pass ----

/** What each problem means, for the person who typed the food. */
export const PROBLEM_TEXT = {
  missing: 'Calories, protein, fat and carbs are all needed (0 is fine).',
  negative: 'A value is below zero.',
  'energy-max': 'More than 900 kcal in 100 g is not possible: pure fat has 900.',
  'macro-max': 'More than 100 g of one nutrient in 100 g is not possible.',
  'sum-max': 'Protein, fat and carbs add up to more than the food weighs. Check the serving weight.',
  'sugar-over-carbs': 'Sugar cannot be more than the carbs it is part of.',
  'satfat-over-fat': 'Saturated fat cannot be more than the fat it is part of.',
  'fiber-max': 'Carbs and fiber add up to more than the food weighs.',
  'sodium-max': 'That much sodium is more than pure salt has.',
  serving: 'The serving weight must be between 1 and 2,000 g.',
  'energy-low': 'The calories are lower than the protein, fat and carbs can explain.',
  'energy-high': 'The calories are higher than the protein, fat and carbs can explain.',
};

/**
 * The energy the stated macronutrients can account for, per 100 g, as a range.
 * The top counts carbohydrate and fiber apart (the European label: 4 kcal per
 * gram of carbohydrate, 2 per gram of fibre); the bottom treats all fiber as
 * part of the carbohydrate and worth nothing (the least a U.S. label may
 * claim). Protein 4, fat 9, alcohol 7.
 * @science Q3
 */
export function energyRange(p) {
  const P = fin(p.protein) ? p.protein : 0;
  const F = fin(p.fat) ? p.fat : 0;
  const C = fin(p.carbs) ? p.carbs : 0;
  const Fi = fin(p.fiber) ? p.fiber : 0;
  const A = fin(p.alcohol) ? p.alcohol : 0;
  const base = 4 * P + 9 * F + 7 * A;
  return { min: base + 4 * Math.max(0, C - Fi), max: base + 4 * C + 2 * Fi };
}

/**
 * How far rounding on a label can move a per-100 g figure. A U.S. label
 * rounds each serving (calories to 5 or 10, grams to 0.5 or 1), so a small
 * serving magnifies it: 5 kcal on a 15 g serving is 33 kcal per 100 g.
 */
function roundingSlack(servingG) {
  if (!(servingG > 0)) return { kcal: 10, grams: 0.5 };
  const k = 100 / Math.max(5, servingG);
  return { kcal: 13.5 * k, grams: 0.5 * k };
}

/**
 * Arithmetic checks on per-100 g values. Returns { impossible, doubtful }:
 * lists of problem codes (see PROBLEM_TEXT). An impossible record is refused
 * outright. A doubtful one (its energy does not match its macronutrients) can
 * still be right, for example a sugar-free sweet, but is never approved
 * without a reviewer reading the label.
 * @science Q3
 */
export function checkNumbers(per100, { servingG = null } = {}) {
  const p = per100 || {};
  const impossible = [];
  const doubtful = [];
  const core = ['kcal', 'protein', 'fat', 'carbs'];
  if (core.some((k) => !fin(p[k]))) return { impossible: ['missing'], doubtful };
  const extra = ['fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol'].filter((k) => p[k] !== undefined && p[k] !== null);
  if (extra.some((k) => !fin(p[k]))) return { impossible: ['missing'], doubtful };
  if ([...core, ...extra].some((k) => p[k] < 0)) impossible.push('negative');
  if (p.kcal > 902) impossible.push('energy-max');
  if ([p.protein, p.fat, p.carbs, p.fiber, p.sugar, p.satFat, p.alcohol].some((v) => fin(v) && v > 100)) impossible.push('macro-max');
  if (p.protein + p.fat + p.carbs + (fin(p.alcohol) ? p.alcohol : 0) > 105) impossible.push('sum-max');
  const part = (whole) => 0.5 + whole * 0.05;
  if (fin(p.sugar) && p.sugar > p.carbs + part(p.carbs)) impossible.push('sugar-over-carbs');
  if (fin(p.satFat) && p.satFat > p.fat + part(p.fat)) impossible.push('satfat-over-fat');
  // European labels count fiber outside carbohydrate, so the two together are the limit.
  if (fin(p.fiber) && p.fiber + p.carbs > 105 && p.fiber > p.carbs + part(p.carbs)) impossible.push('fiber-max');
  if (fin(p.sodiumMg) && p.sodiumMg > 39500) impossible.push('sodium-max');
  if (servingG !== null && servingG !== undefined && !(servingG >= 1 && servingG <= 2000)) impossible.push('serving');
  if (!impossible.length) {
    const { min, max } = energyRange(p);
    const slack = roundingSlack(servingG).kcal;
    if (p.kcal < min * 0.8 - slack) doubtful.push('energy-low');
    if (p.kcal > max * 1.2 + slack) doubtful.push('energy-high');
  }
  return { impossible, doubtful };
}

// ---- Q4: do two readings of a label agree? ----

const COMPARED = [
  { key: 'kcal', must: true },
  { key: 'protein', must: true },
  { key: 'fat', must: true },
  { key: 'carbs', must: true },
  { key: 'fiber', must: false },
  { key: 'sugar', must: false },
  { key: 'satFat', must: false },
  { key: 'sodiumMg', must: false },
];

/**
 * Compare two per-100 g records of what should be the same label. Calories,
 * protein, fat and carbs must be in both; fiber, sugar, saturated fat and
 * sodium are compared when both give them. Two honest copies of one label
 * differ only by rounding, so the allowance is small: 5% (at least 5 kcal,
 * 0.6 g or 15 mg of sodium at 10%) plus the rounding of the serving.
 * Returns { agree, compared, diffs: [{ key, a, b }] }.
 * @science Q4
 */
export function sameLabel(a, b, { servingG = null } = {}) {
  const diffs = [];
  let compared = 0;
  const slack = roundingSlack(servingG);
  const round = servingG > 0 ? { kcal: Math.min(25, slack.kcal / 2.7), grams: Math.min(2.5, slack.grams / 2) } : { kcal: 0, grams: 0 };
  for (const { key, must } of COMPARED) {
    const x = a ? a[key] : undefined;
    const y = b ? b[key] : undefined;
    if (!fin(x) || !fin(y)) {
      if (must) diffs.push({ key, a: fin(x) ? x : null, b: fin(y) ? y : null });
      continue;
    }
    compared += 1;
    const big = Math.max(Math.abs(x), Math.abs(y));
    const allowed = key === 'kcal' ? Math.max(5, big * 0.05) + round.kcal
      : key === 'sodiumMg' ? Math.max(15, big * 0.1) + (servingG > 0 ? Math.min(100, 1000 / servingG) : 0)
        : Math.max(0.6, big * 0.06) + round.grams;
    if (Math.abs(x - y) > allowed) diffs.push({ key, a: x, b: y });
  }
  return { agree: diffs.length === 0 && compared >= 4, compared, diffs };
}

// ---- cleaning what arrives from outside ----

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const BAD_NAME = /https?:|www\.|[<>{}]|@\w+\.|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/i;

function cleanPer100(raw) {
  const out = {};
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const k of ['kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol']) {
    const v = src[k];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    out[k] = Number.isFinite(n) ? (k === 'kcal' || k === 'sodiumMg' ? Math.round(n) : r1(n)) : NaN;
  }
  return out;
}

/**
 * A food somebody wants to share, made safe and checked (Q3). Returns
 * { ok, food, problems, doubtful }: `food` is a clean Food with id
 * `off:<barcode>`; `problems` are codes from PROBLEM_TEXT plus 'name' and
 * 'barcode'. A shared food must be a packaged product with a real barcode:
 * that is what lets anyone check it against the package.
 * @science Q3 Q8
 */
export function cleanSubmission(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const problems = [];
  const name = text(r.name, 120);
  const brand = text(r.brand, 60);
  if (name.length < 2 || !/\p{L}/u.test(name) || BAD_NAME.test(name) || BAD_NAME.test(brand)) problems.push('name');
  const code = gtin(r.code);
  if (!code) problems.push('barcode');
  const per100 = cleanPer100(r.per100);
  const portions = (Array.isArray(r.portions) ? r.portions : []).slice(0, 2)
    .map((p) => ({ label: text(p && p.label, 40), grams: r1(Number(p && p.grams)) }))
    .filter((p) => p.label && p.grams >= 1 && p.grams <= 2000);
  const servingG = portions.length ? portions[0].grams : null;
  const numbers = checkNumbers(per100, { servingG });
  problems.push(...numbers.impossible);
  const food = {
    id: code ? `off:${code.replace(/^0+/, '')}` : null, code: code ? code.replace(/^0+/, '') : null, name, brand, source: 'custom',
    per100, portions, liquid: !!r.liquid, ingredients: text(r.ingredients, 1500), categories: '',
  };
  return { ok: problems.length === 0, food, problems, doubtful: numbers.doubtful };
}

/**
 * A vision model's reading of a nutrition label, turned into per-100 g
 * values. The model reports what is printed (per serving or per 100 g); the
 * conversion is done here. Returns { per100, servingG } or null when the
 * reading is not usable (no label, a missing core value, impossible numbers).
 * @science Q4
 */
export function labelReading(raw) {
  const r = raw && typeof raw === 'object' ? raw : null;
  if (!r) return null;
  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const basis = String(r.basis || '').toLowerCase();
  const servingG = num(r.servingGrams) > 0 ? num(r.servingGrams) : num(r.servingMl) > 0 ? num(r.servingMl) : null;
  let factor;
  if (basis === '100g' || basis === '100ml' || basis === '100') factor = 1;
  else if (basis === 'serving' && servingG >= 1 && servingG <= 2000) factor = 100 / servingG;
  else return null;
  const per100 = {};
  for (const k of ['kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg']) {
    const v = num(r[k]);
    if (v === null) continue;
    if (!Number.isFinite(v) || v < 0) return null;
    per100[k] = k === 'kcal' || k === 'sodiumMg' ? Math.round(v * factor) : r1(v * factor);
  }
  if (['kcal', 'protein', 'fat', 'carbs'].some((k) => !fin(per100[k]))) return null;
  if (checkNumbers(per100).impossible.length) return null;
  return { per100, servingG: factor === 1 ? null : servingG };
}

// ---- Q5: the decision ----

/**
 * What happens to a submitted food. `evidence` is a list of
 * { source: 'usda-label' | 'label-photo' | 'off', agree, diffs } from sources
 * that did not come from the typed values. Returns { state, method, reason }:
 *   - 'rejected': impossible numbers, or the manufacturer's label filed with
 *     USDA says otherwise (that label is already in the app);
 *   - 'approved': clean numbers that agree with the USDA label or with a photo
 *     of the label, and nothing stronger disagrees;
 *   - 'pending': everything else waits for a reviewer. Agreement with Open
 *     Food Facts alone never approves: it is another volunteer's typing.
 * @science Q5
 */
export function verdict({ problems = [], doubtful = [], evidence = [] } = {}) {
  if (problems.length) return { state: 'rejected', method: null, reason: problems.map((c) => PROBLEM_TEXT[c] || (c === 'name' ? 'The name is not usable.' : c === 'barcode' ? 'That is not a complete barcode.' : c)).join(' ') };
  const by = (source) => evidence.find((e) => e && e.source === source);
  const usda = by('usda-label');
  if (usda && !usda.agree) return { state: 'rejected', method: null, reason: 'USDA holds the manufacturer\'s own label for this barcode and its numbers differ from these. Scan the barcode to use that entry.' };
  if (usda && usda.agree) return { state: 'approved', method: 'usda-label', reason: '' };
  const photo = by('label-photo');
  if (photo && photo.agree && !doubtful.length) return { state: 'approved', method: 'label-photo', reason: '' };
  return { state: 'pending', method: null, reason: photo && !photo.agree ? 'The numbers typed and the label photo did not match; a reviewer will look.' : doubtful.length ? `${PROBLEM_TEXT[doubtful[0]]} A reviewer will look at the label.` : 'Waiting for a reviewer to check it against the label.' };
}

/**
 * Is a reviewer's decision complete? An approval must say what the numbers
 * were checked against (one of REVIEW_METHODS) and add a note a later reader
 * can follow (where the label was seen), and the numbers must not be
 * impossible. A refusal needs a reason the submitter can read. Returns a list
 * of what is missing; empty means the decision can be recorded.
 * @science Q6
 */
export function reviewProblems({ decision, method, note, by, per100, servingG = null } = {}) {
  const out = [];
  if (!['approve', 'reject'].includes(decision)) out.push('decision must be approve or reject');
  if (text(by, 40).length < 2) out.push('say who reviewed it');
  if (decision === 'approve') {
    if (!Object.prototype.hasOwnProperty.call(REVIEW_METHODS, method)) out.push(`method must be one of: ${Object.keys(REVIEW_METHODS).join(', ')}`);
    if (text(note, 400).length < 12) out.push('a note saying where the label was seen is needed');
    const n = checkNumbers(per100, { servingG });
    if (n.impossible.length) out.push(`impossible numbers: ${n.impossible.join(', ')}`);
  }
  if (decision === 'reject' && text(note, 400).length < 8) out.push('a reason the submitter can read is needed');
  return out;
}

/** The words a verified food is found by: lower case, no accents, brand and name. */
export function foodWords(food) {
  return `${(food && food.brand) || ''} ${(food && food.name) || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’']s\b/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1 || /\d/.test(w)).slice(0, 24);
}
