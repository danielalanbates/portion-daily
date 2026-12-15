// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — build the on-device table of common foods.
//
//   node tools/portion-daily/build_foods.mjs --bulk <folder of unzipped USDA downloads>   (the full build)
//   node tools/portion-daily/build_foods.mjs --sources                                    (no network, fewer nutrients)
//   node tools/portion-daily/build_foods.mjs <folder with list-*.json pages>              (old API pages)
//
// --bulk reads the USDA bulk JSON files (see tools/portion-daily/usda_bulk.mjs
// for the list): every SR Legacy food, the Foundation foods and the survey
// foods (FNDDS: dishes as people eat them, fast food and restaurant food
// included), each with all its nutrients and USDA's own household portions.
// It also writes the vitamin and mineral table (foods-micros.json), which
// turns on the Micronutrients level.
//
// Get the downloads with tools/portion-daily/fetch_usda.sh <folder> (no key needed).
//
// --sources builds from the files committed in tools/portion-daily/sources/
// (no network): fdc-sr-legacy-foundation-flat.json holds every SR Legacy food
// plus the FDC Foundation foods with energy and the three macronutrients;
// fdc-extra-nutrients.json adds fiber, sugar, saturated fat, sodium and
// alcohol where the API pages gave them. It was the build before the bulk
// files could be downloaded and is kept for a machine with no network; it
// refuses to replace a --bulk table unless --force is given.
//
// Source: USDA FoodData Central, "SR Legacy" (April 2018), public domain,
// fetched page by page from the public API
// (https://api.nal.usda.gov/fdc/v1/foods/list?dataType=SR%20Legacy). The pages
// are not committed; the output is: public/portion-daily/js/data/foods-generic.json.
//
// What this adds to the raw data (tools/portion-daily/food-curation.mjs):
//   • household portions for everyday foods ("1 large egg", "1 cup cooked");
//   • a "common" mark, so "egg" finds a plain egg before egg noodles;
//   • plainer names for the foods people search most.
// Nutrient values are never edited.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMON, PORTIONS, SKIP } from './food-curation.mjs';
import { streamFoods, findBulk, usdaPortions, nutrientAmounts } from './usda_bulk.mjs';
import { writeMicros, microNumbers } from './extract_micros.mjs';

const bulkDir = process.argv[2] === '--bulk' ? process.argv[3] : null;
const dir = bulkDir ? '--bulk' : process.argv[2];
if (!dir || (process.argv[2] === '--bulk' && !bulkDir)) { console.error('usage: node tools/portion-daily/build_foods.mjs --bulk <folder> | --sources | <pages folder>'); process.exit(2); }
const OUT = fileURLToPath(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url));

const NUTRIENT = { 208: 'kcal', 203: 'protein', 204: 'fat', 205: 'carbs', 291: 'fiber', 269: 'sugar', 606: 'satFat', 307: 'sodiumMg', 221: 'alcohol' };
export const FIELDS = ['id', 'name', 'kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol', 'portions', 'common'];

const r1 = (n) => Math.round(n * 10) / 10;

/** "PILLSBURY GRANDS, Buttermilk Biscuits" -> "Pillsbury Grands, Buttermilk Biscuits" (only all-capital words change). */
function tidyName(name) {
  // Short all-capital words that are ordinary words in a brand ("PIZZA HUT", "BIG MAC"), not initials (KFC, BBQ, USA stay).
  const SHORT = new Set(['HUT', 'BIG', 'MAC', 'BAR', 'HOT', 'RED', 'SUN', 'JOY', 'KIT', 'KAT', 'NUT', 'OAT', 'WAY', 'MIX', 'POT', 'MAN', 'PIT', 'SAM', 'BUD', 'GO', 'OH']);
  const SMALL = new Set(['THE', 'OF', 'ON', 'AND', 'BY', 'TO']);
  return String(name)
    .replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/g, '').replace(/\s*\(For Reference Only\)/gi, '').replace(/,\s*NFS\b/g, '')
    .replace(/\bMc([A-Z])([A-Z]+)('S)?\b/g, (m, a, rest, s) => `Mc${a}${rest.toLowerCase()}${s ? "'s" : ''}`)   // McDONALD'S -> McDonald's
    .replace(/\b[A-Z][A-Z'&-]{3,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase())
    .replace(/\b[A-Z]{2,3}\b/g, (w) => (SHORT.has(w) ? w.charAt(0) + w.slice(1).toLowerCase() : SMALL.has(w) ? w.toLowerCase() : w))
    .replace(/\bMcDonalds\b/g, "McDonald's")
    .replace(/\s+/g, ' ').trim();
}

/** Committed sources -> the same item shape as an API page. */
function itemsFromSources() {
  const src = fileURLToPath(new URL('./sources/', import.meta.url));
  const flat = JSON.parse(readFileSync(join(src, 'fdc-sr-legacy-foundation-flat.json'), 'utf8'));
  const extra = JSON.parse(readFileSync(join(src, 'fdc-extra-nutrients.json'), 'utf8'));
  const num = { fiber: 291, sugar: 269, satFat: 606, sodiumMg: 307, alcohol: 221 };
  return flat.map((f) => {
    const n = [{ number: 208, amount: f.kcal }, { number: 203, amount: f.p }, { number: 204, amount: f.f }, { number: 205, amount: f.c }];
    const e = extra.foods[String(f.fdcId)];
    if (e) extra.fields.forEach((k, i) => { if (e[i] !== null && e[i] !== undefined) n.push({ number: num[k], amount: e[i] }); });
    return { fdcId: f.fdcId, description: f.name, foodNutrients: n, dataType: f.dataType };
  });
}

// Survey (FNDDS) wording that is survey jargon, not food: "NFS" (not further
// specified) and "NS as to …" (not specified as to …).
function plainSurveyName(name) {
  return String(name)
    .replace(/,?\s*NS as to [^,]*/gi, '')
    .replace(/,?\s*NFS\b/g, '')
    .replace(/\s+,/g, ',').replace(/\s+/g, ' ').replace(/^,\s*|,\s*$/g, '').trim();
}
const SURVEY_SKIP = [/^Baby Toddler/i, /baby food/i, /^Infant formula/i, /^Human milk/i, /^Formula,/i, /^Nutritional (powder|supplement)/i, /^Protein (powder|supplement)/i, /dietary supplement/i];
const SURVEY_SKIP_GROUPS = /^(Baby |Formula|Human milk|Protein and nutritional powders)/i;

/** The bulk downloads -> the same item shape as an API page, plus USDA portions and micronutrients. */
async function itemsFromBulk(folder) {
  const files = [
    ['sr_legacy_food', findBulk(folder, /sr_legacy_food_json.*\.json$/)],
    ['foundation_food', findBulk(folder, /foundation_food_json.*\.json$/)],
    ['survey_fndds_food', findBulk(folder, /^surveyDownload\.json$|survey_food_json.*\.json$/)],
  ];
  const missing = files.filter(([, f]) => !f).map(([k]) => k);
  if (missing.length) { console.error(`--bulk: no ${missing.join(', ')} JSON in ${folder} (see tools/portion-daily/usda_bulk.mjs for the downloads)`); process.exit(2); }
  const micro = microNumbers();
  const out = [];
  for (const [dataType, file] of files) {
    let n = 0;
    for await (const food of streamFoods(file)) {
      const amounts = nutrientAmounts(food);
      // Foundation foods give energy by Atwater factors (958 specific, 957 general) and sugars as 269.3.
      const kcal = amounts['208'] ?? amounts['958'] ?? amounts['957'] ?? (amounts['268'] !== undefined ? amounts['268'] / 4.184 : undefined);
      const nutrients = [{ number: 208, amount: kcal }, { number: 203, amount: amounts['203'] }, { number: 204, amount: amounts['204'] }, { number: 205, amount: amounts['205'] },
        { number: 291, amount: amounts['291'] ?? amounts['293'] }, { number: 269, amount: amounts['269'] ?? amounts['269.3'] }, { number: 606, amount: amounts['606'] },
        { number: 307, amount: amounts['307'] }, { number: 221, amount: amounts['221'] }].filter((x) => Number.isFinite(x.amount));
      const micros = {};
      for (const [nbr, v] of Object.entries(amounts)) { const hit = micro.get(nbr); if (hit) micros[hit.alt ? `${hit.key}~alt` : hit.key] = v; }
      const survey = dataType === 'survey_fndds_food';
      const group = survey ? (food.wweiaFoodCategory && food.wweiaFoodCategory.wweiaFoodCategoryDescription) || '' : (food.foodCategory && food.foodCategory.description) || '';
      if (survey && (SURVEY_SKIP_GROUPS.test(group) || SURVEY_SKIP.some((re) => re.test(food.description)))) continue;
      out.push({ fdcId: food.fdcId, description: survey ? plainSurveyName(food.description) : food.description, foodNutrients: nutrients, dataType, usdaPortions: usdaPortions(food), micros, survey });
      n += 1;
    }
    console.log(`  ${dataType}: ${n} foods read`);
  }
  return out;
}

const fromSources = dir === '--sources';
const fromBulk = dir === '--bulk';
// The shipped table is the full (bulk) build. The two older modes make a
// smaller one with fewer nutrients and no survey foods: never by accident.
if (!fromBulk && !process.argv.includes('--force')) {
  let shipped = null;
  try { shipped = JSON.parse(readFileSync(OUT, 'utf8')).pages; } catch { /* no table yet */ }
  if (shipped === 'bulk') {
    console.error('The table in the app was built with --bulk (SR Legacy + Foundation + survey foods).\nThis mode would replace it with a smaller table. Run tools/portion-daily/fetch_usda.sh <folder> and\nbuild_foods.mjs --bulk <folder>, or add --force to go ahead anyway.');
    process.exit(2);
  }
}
const bulkItems = fromBulk ? await itemsFromBulk(bulkDir) : null;
const pages = fromSources ? ['sources'] : fromBulk ? ['bulk'] : readdirSync(dir).filter((f) => /^list-\d+\.json$/.test(f)).sort();
if (!pages.length) { console.error(`no list-*.json pages in ${dir}`); process.exit(2); }

const foods = [];
const seen = new Set();
let dropped = 0;
for (const file of pages) {
  for (const item of (fromSources ? itemsFromSources() : fromBulk ? bulkItems : JSON.parse(readFileSync(join(dir, file), 'utf8')))) {
    if (!item || seen.has(item.fdcId)) continue;
    seen.add(item.fdcId);
    const v = {};
    for (const n of item.foodNutrients || []) {
      const key = NUTRIENT[Number(n.number)];
      if (key && Number.isFinite(n.amount)) v[key] = n.amount;
    }
    // Energy is sometimes given only in kJ (268): 1 kcal = 4.184 kJ.
    if (!Number.isFinite(v.kcal)) {
      const kj = (item.foodNutrients || []).find((n) => Number(n.number) === 268);
      if (kj && Number.isFinite(kj.amount)) v.kcal = kj.amount / 4.184;
    }
    const name = tidyName(item.description);
    if (!name || !Number.isFinite(v.kcal) || SKIP.some((re) => re.test(name))) { dropped += 1; continue; }
    const macros = (v.protein || 0) + (v.fat || 0) + (v.carbs || 0);
    if (macros > 101 || v.kcal > 905) { dropped += 1; continue; }
    foods.push({ id: item.fdcId, name, v, foundation: item.dataType === 'foundation_food', survey: !!item.survey, usda: item.usdaPortions || [], micros: item.micros || null });
  }
}

// Curation: common foods (with plainer names) and household portions.
const unmatched = [];
const common = new Map(); // fdcId -> plain name
for (const [pattern, plain] of COMMON) {
  const hits = foods.filter((f) => pattern.test(f.name));
  if (!hits.length) { unmatched.push(String(pattern)); continue; }
  // The shortest description is the plainest form of the food. SR Legacy wins
  // over a Foundation food of the same name, so the tested values stay put.
  hits.sort((a, b) => (a.foundation - b.foundation) || (a.name.length - b.name.length));
  if (!common.has(hits[0].id)) common.set(hits[0].id, { plain: plain || null, rank: COMMON.length - common.size });
}
const MAX_PORTIONS = 4;
/** The app's own everyday portions first, then USDA's household measures for that food. */
function portionsFor(name, usda = []) {
  const out = [];
  for (const [pattern, label, grams] of PORTIONS) {
    if (pattern.test(name) && !out.some((p) => p[0] === label)) out.push([label, grams]);
    if (out.length >= 3) break;
  }
  for (const [label, grams] of usda) {
    if (out.length >= MAX_PORTIONS) break;
    if (out.some(([l, g]) => l.toLowerCase() === label.toLowerCase() || Math.abs(g - grams) <= Math.max(1, g * 0.03))) continue;
    out.push([label, grams]);
  }
  return out;
}

// One entry per name: the Foundation set repeats some SR Legacy names (and
// itself) with slightly different values. Keep SR Legacy, else the first seen.
// The name the app shows: the curated plain name when there is one.
const shownName = (f) => { const c = common.get(f.id); return (c && c.plain) || f.name; };
const byName = new Map();
for (const f of foods) {
  const key = shownName(f).toLowerCase();
  const had = byName.get(key);
  // SR Legacy first, then Foundation, then the survey foods; a curated common food always stays.
  const order = (x) => (x.survey ? 2 : x.foundation ? 1 : 0);
  if (!had || (order(f) < order(had) && !common.has(had.id)) || (common.has(f.id) && !common.has(had.id))) byName.set(key, f);
}
const unique = foods.filter((f) => byName.get(shownName(f).toLowerCase()) === f);
const duplicates = foods.length - unique.length;

const rows = unique.map((f) => {
  const c = common.get(f.id);
  const name = (c && c.plain) || f.name;
  const opt = (k, places = 1) => (Number.isFinite(f.v[k]) ? (places === 0 ? Math.round(f.v[k]) : r1(f.v[k])) : null);
  return [
    f.id, name, Math.round(f.v.kcal), r1(f.v.protein || 0), r1(f.v.fat || 0), r1(f.v.carbs || 0),
    opt('fiber'), opt('sugar'), opt('satFat'), opt('sodiumMg', 0), f.v.alcohol > 0 ? r1(f.v.alcohol) : null,
    portionsFor(f.name, f.usda), c ? c.rank : 0,
  ];
});
rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

// The "common" field is 0 for other foods, else a rank: the earlier a food is
// listed in food-curation.mjs COMMON, the higher, so "egg" finds a whole egg
// before egg white when both match equally.
const doc = {
  source: fromBulk ? 'USDA FoodData Central: SR Legacy (April 2018), Foundation Foods and the survey foods (FNDDS). Public domain. https://fdc.nal.usda.gov' : 'USDA FoodData Central, SR Legacy (April 2018). Public domain. https://fdc.nal.usda.gov',
  note: 'Values per 100 g of the edible portion. The "common" mark and some everyday portions are editorial additions by Portion Daily; the other portions are USDA household measures; nutrient values are unchanged.',
  pages: fromSources ? 'sources' : fromBulk ? 'bulk' : pages.length,
  fields: FIELDS,
  foods: rows,
};
// One food per line: readable diffs, and it compresses well.
const json = `{"source":${JSON.stringify(doc.source)},"note":${JSON.stringify(doc.note)},"pages":${JSON.stringify(doc.pages)},"fields":${JSON.stringify(doc.fields)},"foods":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
writeFileSync(OUT, json);
if (fromBulk) {
  const found = new Map();
  for (const f of unique) if (f.micros && Object.keys(f.micros).length) found.set(String(f.id), f.micros);
  const m = writeMicros(found, 'USDA FoodData Central (SR Legacy, Foundation Foods and FNDDS survey foods), public domain. Amounts per 100 g. Built by tools/portion-daily/build_foods.mjs --bulk.', fileURLToPath(new URL('../../public/portion-daily/js/data/', import.meta.url)));
  console.log(`vitamins and minerals for ${m.count} foods (${m.kb} KB)`);
}
console.log(`${rows.length} foods from ${fromSources ? 'committed sources' : fromBulk ? 'the bulk downloads' : `${pages.length} pages`} (${dropped} dropped, ${duplicates} repeated names merged), ${common.size} marked common, ${rows.filter((r) => r[11].length).length} with portions, ${(json.length / 1024).toFixed(0)} KB`);
if (unmatched.length) console.log(`curation patterns that matched nothing (${unmatched.length}):\n  ${unmatched.join('\n  ')}`);
