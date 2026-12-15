// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — micronutrients (vitamins and minerals). The fullest tracking
// level ("Micronutrients", level 4) shows how a day's food compares with the
// adult Dietary Reference Intakes (NASEM). The values come from USDA
// FoodData Central (js/data/foods-micros.json, built by
// tools/portion-daily/extract_micros.mjs) and are looked up by the entry's
// foodId ('usda:<fdcId>'), so entries logged before this level existed count
// too. Rules V1–V5 in docs/portion-daily/SCIENCE.md. Pure functions;
// unit-tested under Node.

/**
 * The tracked micronutrients. `nbr` is the USDA nutrient number used by the
 * extractor; `unit` is the unit of both the data and the reference intake.
 * The order is the order shown in the app (vitamins, then minerals).
 */
export const MICROS = [
  { key: 'vitA', label: 'Vitamin A', unit: 'µg', nbr: '320', kind: 'vitamin' },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', nbr: '401', kind: 'vitamin' },
  { key: 'vitD', label: 'Vitamin D', unit: 'µg', nbr: '328', kind: 'vitamin' },
  { key: 'vitE', label: 'Vitamin E', unit: 'mg', nbr: '323', kind: 'vitamin' },
  { key: 'vitK', label: 'Vitamin K', unit: 'µg', nbr: '430', kind: 'vitamin' },
  { key: 'thiamin', label: 'Thiamin (B1)', unit: 'mg', nbr: '404', kind: 'vitamin' },
  { key: 'riboflavin', label: 'Riboflavin (B2)', unit: 'mg', nbr: '405', kind: 'vitamin' },
  { key: 'niacin', label: 'Niacin (B3)', unit: 'mg', nbr: '406', kind: 'vitamin' },
  { key: 'b6', label: 'Vitamin B6', unit: 'mg', nbr: '415', kind: 'vitamin' },
  { key: 'folate', label: 'Folate', unit: 'µg', nbr: '435', alt: '417', kind: 'vitamin' },
  { key: 'b12', label: 'Vitamin B12', unit: 'µg', nbr: '418', kind: 'vitamin' },
  { key: 'choline', label: 'Choline', unit: 'mg', nbr: '421', kind: 'vitamin' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', nbr: '301', kind: 'mineral' },
  { key: 'iron', label: 'Iron', unit: 'mg', nbr: '303', kind: 'mineral' },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', nbr: '304', kind: 'mineral' },
  { key: 'phosphorus', label: 'Phosphorus', unit: 'mg', nbr: '305', kind: 'mineral' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', nbr: '306', kind: 'mineral' },
  { key: 'zinc', label: 'Zinc', unit: 'mg', nbr: '309', kind: 'mineral' },
  { key: 'copper', label: 'Copper', unit: 'mg', nbr: '312', kind: 'mineral' },
  { key: 'selenium', label: 'Selenium', unit: 'µg', nbr: '317', kind: 'mineral' },
];
export const MICRO_KEYS = MICROS.map((m) => m.key);

/**
 * Adult reference intakes (RDA, or AI where no RDA exists), non-pregnant,
 * non-lactating. [male 19–50, female 19–50, male 51+, female 51+].
 * Source: NASEM Dietary Reference Intakes summary tables (vitamins, elements;
 * potassium 2019 update). Where an age split inside a band exists (vitamin D
 * 71+, calcium men 71+, magnesium 19–30) the band uses the value for most of
 * its years and the exception is applied in referenceFor. @science V1
 */
const DRI = {
  vitA: [900, 700, 900, 700],
  vitC: [90, 75, 90, 75],
  vitD: [15, 15, 15, 15],
  vitE: [15, 15, 15, 15],
  vitK: [120, 90, 120, 90],
  thiamin: [1.2, 1.1, 1.2, 1.1],
  riboflavin: [1.3, 1.1, 1.3, 1.1],
  niacin: [16, 14, 16, 14],
  b6: [1.3, 1.3, 1.7, 1.5],
  folate: [400, 400, 400, 400],
  b12: [2.4, 2.4, 2.4, 2.4],
  choline: [550, 425, 550, 425],
  calcium: [1000, 1000, 1000, 1200],
  iron: [8, 18, 8, 8],
  magnesium: [420, 320, 420, 320],
  phosphorus: [700, 700, 700, 700],
  potassium: [3400, 2600, 3400, 2600],
  zinc: [11, 8, 11, 8],
  copper: [0.9, 0.9, 0.9, 0.9],
  selenium: [55, 55, 55, 55],
};

/**
 * Daily reference intakes for one person. Sex unknown takes the higher of the
 * two values (V2: never set a reference lower than it may need to be). Age
 * unknown uses the 19–50 band. Under 19 also uses 19–50: the app's minor mode
 * already hides numbers, and the table is labeled "adult reference".
 * @science V1 V2
 */
export function referenceFor({ sex = null, age = null } = {}) {
  const older = Number.isFinite(age) && age >= 51;
  const pick = (row) => {
    const m = older ? row[2] : row[0];
    const f = older ? row[3] : row[1];
    return sex === 'male' ? m : sex === 'female' ? f : Math.max(m, f);
  };
  const ref = {};
  for (const k of MICRO_KEYS) ref[k] = pick(DRI[k]);
  if (Number.isFinite(age) && age >= 71) {
    ref.vitD = 20;
    if (sex !== 'female') ref.calcium = 1200;
  }
  if (Number.isFinite(age) && age < 31) {
    ref.magnesium = sex === 'male' ? 400 : sex === 'female' ? 310 : 400;
  }
  return ref;
}

/** USDA fdcId of an entry or food id like 'usda:171287'; null for anything else. */
export function fdcIdOf(foodId) {
  const m = /^usda:(\d+)$/.exec(String(foodId || ''));
  return m ? m[1] : null;
}

/**
 * Sum the micronutrients of a list of entries.
 * `table` is { fields: [keys], foods: { fdcId: [values] } } (foods-micros.json).
 * Returns { totals: {key: number}, coverage: share of logged energy (or grams,
 * when no energy is logged) whose food has vitamin data, known: {key: share} }.
 * A null in the table means "not measured", so it adds nothing and lowers
 * that nutrient's `known` share instead of counting as zero. @science V3
 */
export function sumMicros(entries, table) {
  const totals = {};
  const knownW = {};
  for (const k of MICRO_KEYS) { totals[k] = 0; knownW[k] = 0; }
  let weight = 0;
  let covered = 0;
  const fields = table && Array.isArray(table.fields) ? table.fields : [];
  const foods = table && table.foods ? table.foods : {};
  for (const e of entries || []) {
    const grams = Number(e && e.grams) || 0;
    if (grams <= 0) continue;
    const kcal = e.per100 && Number.isFinite(e.per100.kcal) ? (e.per100.kcal * grams) / 100 : 0;
    const w = kcal > 0 ? kcal : grams / 10;
    weight += w;
    const id = fdcIdOf(e.foodId);
    const row = id ? foods[id] : null;
    if (!row) continue;
    covered += w;
    fields.forEach((k, i) => {
      if (!(k in totals)) return;
      const v = row[i];
      if (v === null || v === undefined || !Number.isFinite(v)) return;
      totals[k] += (v * grams) / 100;
      knownW[k] += w;
    });
  }
  const known = {};
  for (const k of MICRO_KEYS) known[k] = weight > 0 ? knownW[k] / weight : 0;
  return { totals, coverage: weight > 0 ? covered / weight : 0, known };
}

/**
 * Rows for the screen: one per nutrient with amount, reference and percent,
 * sorted vitamins then minerals. `status` is 'met' at 100 % or more, 'low'
 * under 50 % once the day has enough food to judge (V4), otherwise 'part'.
 * A nutrient measured for under half of the logged food is 'unknown' (V3).
 * @science V3 V4
 */
export function microRows(sum, ref, { judge = true } = {}) {
  return MICROS.map((m) => {
    const amount = sum.totals[m.key] || 0;
    const target = ref[m.key];
    const pct = target > 0 ? Math.round((amount / target) * 100) : 0;
    const unknown = (sum.known[m.key] || 0) < 0.5;
    const status = unknown ? 'unknown' : pct >= 100 ? 'met' : judge && pct < 50 ? 'low' : 'part';
    return { ...m, amount, target, pct, status };
  });
}

/** Round an amount for display in its unit: one decimal under 10, whole numbers above. */
export function microAmount(value, unit) {
  const v = Number(value) || 0;
  // Small amounts keep two decimals so 0.04 mg of copper never reads as 0 mg.
  const n = v < 1 ? Math.round(v * 100) / 100 : v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  return `${n.toLocaleString('en-US')} ${unit}`;
}

/**
 * A food's micronutrients per a given amount, for the food sheet.
 * Returns [{key,label,unit,amount}] for the measured ones, or [] when the
 * food has no data.
 */
export function foodMicros(foodId, grams, table) {
  const id = fdcIdOf(foodId);
  if (!id || !table || !table.foods || !table.foods[id]) return [];
  const row = table.foods[id];
  const out = [];
  for (const m of MICROS) {
    const i = table.fields.indexOf(m.key);
    const v = i >= 0 ? row[i] : null;
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    out.push({ key: m.key, label: m.label, unit: m.unit, amount: (v * grams) / 100 });
  }
  return out;
}
