// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — build the on-device table of common foods.
//
//   node tools/portion-daily/build_foods.mjs <folder with list-*.json pages>
//   node tools/portion-daily/build_foods.mjs --sources
//
// --sources builds from the files committed in tools/portion-daily/sources/
// (no network): fdc-sr-legacy-foundation-flat.json holds every SR Legacy food
// plus the FDC Foundation foods with energy and the three macronutrients;
// fdc-extra-nutrients.json adds fiber, sugar, saturated fat, sodium and
// alcohol where the API pages gave them. Use it until the full dataset can be
// downloaded (see docs/portion-daily/ROADMAP.md).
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

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/portion-daily/build_foods.mjs <pages folder>'); process.exit(2); }
const OUT = fileURLToPath(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url));

const NUTRIENT = { 208: 'kcal', 203: 'protein', 204: 'fat', 205: 'carbs', 291: 'fiber', 269: 'sugar', 606: 'satFat', 307: 'sodiumMg', 221: 'alcohol' };
export const FIELDS = ['id', 'name', 'kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol', 'portions', 'common'];

const r1 = (n) => Math.round(n * 10) / 10;

/** "PILLSBURY GRANDS, Buttermilk Biscuits" -> "Pillsbury Grands, Buttermilk Biscuits" (only all-capital words change). */
function tidyName(name) {
  return String(name).replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/g, '').replace(/\b[A-Z][A-Z'&-]{3,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase()).replace(/\s+/g, ' ').trim();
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

const fromSources = dir === '--sources';
const pages = fromSources ? ['sources'] : readdirSync(dir).filter((f) => /^list-\d+\.json$/.test(f)).sort();
if (!pages.length) { console.error(`no list-*.json pages in ${dir}`); process.exit(2); }

const foods = [];
const seen = new Set();
let dropped = 0;
for (const file of pages) {
  for (const item of (fromSources ? itemsFromSources() : JSON.parse(readFileSync(join(dir, file), 'utf8')))) {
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
    foods.push({ id: item.fdcId, name, v, foundation: item.dataType === 'foundation_food' });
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
function portionsFor(name) {
  const out = [];
  for (const [pattern, label, grams] of PORTIONS) {
    if (pattern.test(name) && !out.some((p) => p[0] === label)) out.push([label, grams]);
    if (out.length >= 3) break;
  }
  return out;
}

// One entry per name: the Foundation set repeats some SR Legacy names (and
// itself) with slightly different values. Keep SR Legacy, else the first seen.
const byName = new Map();
for (const f of foods) {
  const key = f.name.toLowerCase();
  const had = byName.get(key);
  if (!had || (had.foundation && !f.foundation) || common.has(f.id)) byName.set(key, f);
}
const unique = foods.filter((f) => byName.get(f.name.toLowerCase()) === f);
const duplicates = foods.length - unique.length;

const rows = unique.map((f) => {
  const c = common.get(f.id);
  const name = (c && c.plain) || f.name;
  const opt = (k, places = 1) => (Number.isFinite(f.v[k]) ? (places === 0 ? Math.round(f.v[k]) : r1(f.v[k])) : null);
  return [
    f.id, name, Math.round(f.v.kcal), r1(f.v.protein || 0), r1(f.v.fat || 0), r1(f.v.carbs || 0),
    opt('fiber'), opt('sugar'), opt('satFat'), opt('sodiumMg', 0), f.v.alcohol > 0 ? r1(f.v.alcohol) : null,
    portionsFor(f.name), c ? c.rank : 0,
  ];
});
rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

// The "common" field is 0 for other foods, else a rank: the earlier a food is
// listed in food-curation.mjs COMMON, the higher, so "egg" finds a whole egg
// before egg white when both match equally.
const doc = {
  source: 'USDA FoodData Central, SR Legacy (April 2018). Public domain. https://fdc.nal.usda.gov',
  note: 'Values per 100 g of the edible portion. Portions and the "common" mark are editorial additions by Portion Daily; nutrient values are unchanged.',
  pages: fromSources ? 'sources' : pages.length,
  fields: FIELDS,
  foods: rows,
};
// One food per line: readable diffs, and it compresses well.
const json = `{"source":${JSON.stringify(doc.source)},"note":${JSON.stringify(doc.note)},"pages":${JSON.stringify(doc.pages)},"fields":${JSON.stringify(doc.fields)},"foods":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
writeFileSync(OUT, json);
console.log(`${rows.length} foods from ${fromSources ? 'committed sources' : `${pages.length} pages`} (${dropped} dropped, ${duplicates} repeated names merged), ${common.size} marked common, ${rows.filter((r) => r[11].length).length} with portions, ${(json.length / 1024).toFixed(0)} KB`);
if (unmatched.length) console.log(`curation patterns that matched nothing (${unmatched.length}):\n  ${unmatched.join('\n  ')}`);
